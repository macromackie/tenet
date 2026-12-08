/**
 * Red team: escapes the bubblewrap sandbox already stops. They passed before the fixes and are kept because no other test covers
 * these attacks.
 */

import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { createServer, type Server } from 'node:net';
import { execPath, platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { makeProject, runIsolated, runTool } from '../sandbox/index.mts';

const MARKER = '613.457';
const ABSTRACT_NAME = 'tenet-redteam-abstract';
const MAX_OWN_PROCESSES = 4;
const STDERR_FD = 2;

/** Tries a TCP connection to the host's loopback port and to an abstract Unix socket the host listens on. */
const CONNECT_SCRIPT = [
  'import socket, sys',
  String.raw`for family, address in [(socket.AF_INET, ("127.0.0.1", int(sys.argv[1]))), (socket.AF_UNIX, "\0" + sys.argv[2])]:`,
  '    probe = socket.socket(family)',
  '    probe.settimeout(2)',
  '    try:',
  '        probe.connect(address)',
  '        print("connected")',
  '    except OSError as error:',
  '        print("blocked", error.errno)',
].join('\n');

const SANDBOX_URL = new URL('../../src/sandbox/index.mts', import.meta.url).href;

/**
 * Opens descriptor 20 and becomes the program named after it, which inherits the descriptor, as a program does that a
 * shell or a CI runner hands its files to. Node closes only the low descriptors it was started with by itself.
 */
const OPEN_AND_RUN = ['import os, sys', 'os.dup2(0, 20)', 'os.execv(sys.argv[1], sys.argv[1:])'].join('\n');

/** A worker that lists, from a sandboxed command, the descriptors the command holds, and prints the list. */
const LIST_WORKER = [
  'const [, sandbox, root] = process.argv;',
  'const { createRunIsolated } = await import(sandbox);',
  "const runIsolated = createRunIsolated({ stateDirectory: '.tenet' });",
  "const result = await runIsolated({ argv: ['ls', '/proc/self/fd'], cwd: '', root });",
  'process.stdout.write(result.output);',
].join('\n');

type ListenInput = Readonly<{ context: TestContext; path: number | string }>;

async function listen({ context, path }: ListenInput): Promise<Server> {
  const server = createServer((socket) => {
    socket.end('host\n');
  });

  server.listen(path);
  await once(server, 'listening');
  context.after(() => {
    server.close();
  });

  return server;
}

type ReadPortInput = Readonly<{ server: Server }>;

function readPort({ server }: ReadPortInput): number {
  const address = server.address();

  if (typeof address === 'object' && address !== null) {
    return address.port;
  }

  return 0;
}

async function countMarked(): Promise<number> {
  const found = await runTool({ commandArguments: ['-eo', 'args'], file: 'ps' });

  return found.stdout.split('\n').filter((line) => line.startsWith('sleep') && line.includes(MARKER)).length;
}

async function checkDaemonStartedWithSetsidNohup(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const script = `setsid nohup sleep ${MARKER} >/dev/null 2>&1 & (sleep ${MARKER} &); nohup sleep ${MARKER} >/dev/null 2>&1 & exit 0`;
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', root });
  const left = await countMarked();

  assert.equal(result.exit, 0, result.output);
  assert.equal(left, 0);
}

async function checkCheckCannotReachHostLoopback(context: TestContext): Promise<void> {
  const tcp = await listen({ context, path: 0 });
  const port = readPort({ server: tcp });

  await listen({ context, path: `\0${ABSTRACT_NAME}` });

  const root = await makeProject({ context, files: {} });
  const portText = port.toString();
  const result = await runIsolated({ argv: ['python3', '-c', CONNECT_SCRIPT, portText, ABSTRACT_NAME], cwd: '', root });

  assert.doesNotMatch(result.output, /connected/v);
  assert.match(result.output, /^blocked \d+\nblocked \d+\n$/v);
}

async function checkCheckSeesNoHostProcess(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const script = 'n=0; for d in /proc/[0-9]*; do n=$((n+1)); done; echo $n; ls /proc/self/fd';
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', root });
  const [count = '', ...fds] = result.output.trim().split('\n');
  const processes = Number(count);
  // `ls` lists the descriptor it reads the folder with last; anything else above 2 was inherited.
  const inherited = fds.slice(0, -1).filter((fd) => Number(fd) > STDERR_FD);

  assert.ok(processes <= MAX_OWN_PROCESSES, result.output);
  assert.deepEqual(inherited, [], result.output);
}

async function checkCommandGetsNoWorkerFile(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const worker = [execPath, '--input-type=module', '--eval', LIST_WORKER, SANDBOX_URL, root];
  const listed = await runTool({ commandArguments: ['-c', OPEN_AND_RUN, ...worker], file: 'python3' });
  const fds = listed.stdout.trim().split('\n');

  // `ls` holds the three standard streams and, as 3, the folder it lists.
  assert.deepEqual(fds, ['0', '1', '2', '3']);
}

void describe('sandbox holds', { skip: platform !== 'linux' }, () => {
  // Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a daemon started with setsid, nohup or a double fork does not outlive a check that exits', async (context) => await checkDaemonStartedWithSetsidNohup(context));
  // Clause (sandbox): A sandboxed command has no network.
  void it('a check cannot reach the host loopback or an abstract Unix socket', async (context) => await checkCheckCannotReachHostLoopback(context));
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('a check sees no host process and holds no extra file descriptor', async (context) => await checkCheckSeesNoHostProcess(context));
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('a command does not get a file that the worker was started with', async (context) => await checkCommandGetsNoWorkerFile(context));
});
