/**
 * Red team: limits that the kernel enforces by failing a call, not by killing the command. On the bubblewrap backend
 * they hold only through the run's control group, so those tests run where the worker can make one. The container
 * variants run where Docker and the image are present.
 */

import { strict as assert } from 'node:assert';
import { env } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import type { Isolated, IsolatedInput } from '../../protocol/index.mts';
import { hasImage, makeProject, runIsolated, runTool } from '../sandbox/index.mts';

const IMAGE = 'alpine:3.20';
const SMALL_MEMORY = 134_217_728;
const MAX_PROCESSES = 4_096;
const THREADS_TRIED = 4_300;

/** Fills 400 MB, over a 128 MiB limit, and turns any failure into exit code 1, as a check's own runtime may. */
const FILL_MEMORY = ['/bin/sh', '-c', `python3 -c "b = b'x' * 400_000_000" || exit 1`];

/** Starts more threads than the process limit and reports how many started. Each thread counts as a process. */
const THREADS_SCRIPT = [
  'import threading',
  'threading.stack_size(65536)',
  'gate = threading.Event()',
  'started = 0',
  'try:',
  `    for _ in range(${THREADS_TRIED.toString()}):`,
  '        threading.Thread(target=gate.wait).start()',
  '        started += 1',
  'except RuntimeError:',
  '    pass',
  'gate.set()',
  'print(started)',
].join('\n');

const CGROUP_POLLS = 30;
const CGROUP_POLL_MS = 100;

/** Input of `hasRunCgroup`. */
type HasRunCgroupInput = { readonly polls: number };

/** Looks for the control group a running sandbox run made on the host, polling while the run lives. */
async function hasRunCgroup({ polls }: HasRunCgroupInput): Promise<boolean> {
  const found = await runTool({ commandArguments: ['/sys/fs/cgroup', '-maxdepth', '8', '-name', 'tenet-*'], file: 'find' });

  if (found.stdout.trim() !== '') {
    return true;
  }

  if (polls === 0) {
    return false;
  }

  const pause = Effect.sleep(CGROUP_POLL_MS);

  await Effect.runPromise(pause);

  return await hasRunCgroup({ polls: polls - 1 });
}

/** Whether the worker can make a control group for a run here, which bubblewrap runs need for these limits. */
async function hasCgroup(context: TestContext): Promise<boolean> {
  const root = await makeProject({ context, files: {} });
  const running = runIsolated({ argv: ['/bin/sleep', '4'], cwd: '', root });
  const isFound = await hasRunCgroup({ polls: CGROUP_POLLS });

  await running;

  if (!isFound) {
    context.skip('the worker cannot make a control group here, so only the resource limit fallback runs');
  }

  return isFound;
}

/** Input of `runWithCgroup`: the context of the test, and what to run in a fresh project. */
type RunWithCgroupInput = Pick<IsolatedInput, 'argv' | 'limits'> & { readonly context: TestContext };

/** Runs `argv` in a fresh project, or gives none and skips the test when the worker cannot make a control group here. */
async function runWithCgroup({ context, ...run }: RunWithCgroupInput): Promise<Option.Option<Isolated>> {
  if (!(await hasCgroup(context))) {
    return Option.none();
  }

  const root = await makeProject({ context, files: {} });
  const result = await runIsolated({ ...run, cwd: '', root });

  return Option.some(result);
}

/** Use the container backend for this test, or skip it when Docker or the image is missing. */
async function canSelectContainer(context: TestContext): Promise<boolean> {
  if (!(await hasImage({ image: IMAGE }))) {
    context.skip(`docker or the ${IMAGE} image is not available`);

    return false;
  }

  env['TENET_SANDBOX'] = 'container';
  env['TENET_SANDBOX_IMAGE'] = IMAGE;

  context.after(() => {
    Reflect.deleteProperty(env, 'TENET_SANDBOX');
    Reflect.deleteProperty(env, 'TENET_SANDBOX_IMAGE');
  });

  return true;
}

async function checkCheckThatRunsOutOf(context: TestContext): Promise<void> {
  const ran = await runWithCgroup({ argv: FILL_MEMORY, context, limits: { memoryBytes: SMALL_MEMORY } });

  if (Option.isNone(ran)) {
    return;
  }

  const result = ran.value;

  assert.equal(result.ended, 'limit', `a check over the memory limit ended as ${result.ended}: ${result.output}`);
}

async function checkCheckCannotStartMoreProcesses(context: TestContext): Promise<void> {
  const ran = await runWithCgroup({ argv: ['python3', '-c', THREADS_SCRIPT], context });

  if (Option.isNone(ran)) {
    return;
  }

  const result = ran.value;
  const started = Number(result.output);
  const message = `${started.toString()} threads started under a limit of ${MAX_PROCESSES.toString()}`;

  assert.equal(result.ended, 'limit', result.output);
  assert.ok(started <= MAX_PROCESSES, message);
}

async function checkInContainerCheckThatRuns(context: TestContext): Promise<void> {
  if (!(await canSelectContainer(context))) {
    return;
  }

  const root = await makeProject({ context, files: {} });
  const argv = ['/bin/sh', '-c', 'head -c 400000000 /dev/zero | tail > /dev/null'];
  const result = await runIsolated({ argv, cwd: '', limits: { memoryBytes: SMALL_MEMORY }, root });

  assert.equal(result.ended, 'limit', result.output);
}

async function checkInContainerCheckCannotStart(context: TestContext): Promise<void> {
  if (!(await canSelectContainer(context))) {
    return;
  }

  const root = await makeProject({ context, files: {} });
  // Once the limit is reached the shell cannot fork, so the count uses builtins only.
  const loop = `(i=0; while [ $i -lt ${THREADS_TRIED.toString()} ]; do sleep 30 & i=$((i+1)); done) 2>/dev/null`;
  const script = `${loop}; n=0; for d in /proc/[0-9]*; do n=$((n+1)); done; echo $n; kill -9 -1`;
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', root });
  const counted = Number(result.output);
  const message = `${counted.toString()} processes ran under a limit of ${MAX_PROCESSES.toString()}`;

  assert.ok(counted <= MAX_PROCESSES, message);
}

/** Prints the user id, the effective capabilities and the no-new-privileges flag, then writes a file in the view. */
const WHO_AM_I = String.raw`id -u; grep -E '^(CapEff|NoNewPrivs):' /proc/self/status | tr -s ' \t' ' '; echo written > mine.txt && cat mine.txt`;

async function checkInContainerCheckRunsAs(context: TestContext): Promise<void> {
  if (!(await canSelectContainer(context))) {
    return;
  }

  const root = await makeProject({ context, files: {} });
  const result = await runIsolated({ argv: ['/bin/sh', '-c', WHO_AM_I], cwd: '', root });
  const [uid = '', ...rest] = result.output.trim().split('\n');

  assert.equal(result.ended, 'exit', result.output);
  assert.notEqual(uid, '0', 'the check ran as root');
  assert.deepEqual(rest, ['CapEff: 0000000000000000', 'NoNewPrivs: 1', 'written']);
}

void describe('sandbox limits', () => {
  // Clause (sandbox): A command that exceeds a time, memory or process limit ends as an error.
  void it('a check that runs out of memory and exits 1 ends as limit', async (context) => await checkCheckThatRunsOutOf(context));
  // Clause (sandbox): A command that exceeds a time, memory or process limit ends as an error.
  void it('a check cannot start more processes than the process limit, and ends as limit', async (context) => await checkCheckCannotStartMoreProcesses(context));
  // Clause (sandbox): A command that exceeds a time, memory or process limit ends as an error.
  void it('in a container, a check that runs out of memory ends as limit', async (context) => await checkInContainerCheckThatRuns(context));
  // Clause (sandbox): A command that exceeds a time, memory or process limit ends as an error.
  void it('in a container, a check cannot start more processes than the process limit', async (context) => await checkInContainerCheckCannotStart(context));
  // Clause (sandbox): A command that exceeds a time, memory or process limit ends as an error.
  void it('in a container, a check runs as a user without privileges and with every capability dropped', async (context) => await checkInContainerCheckRunsAs(context));
});
