import { strict as assert } from 'node:assert';
import { realpath } from 'node:fs/promises';
import { homedir } from 'node:os';
import { env, platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { assertSandboxAvailable } from 'tenet/sandbox';
import { makeProject } from './make-project.mts';
import { readText } from './read-text.mts';
import { readWriteRefusal } from './read-write-refusal.mts';
import { runIsolated } from './test-sandbox.mts';

const DARWIN_SHELL_VARS: ReadonlySet<string> = new Set(['SHLVL', '_']);

const NETWORK_PROBE = [
  'const s = require("node:net").connect({ host: "1.1.1.1", port: 80 });',
  's.on("connect", () => { console.log("connected"); process.exit(0); });',
  's.on("error", (e) => { console.log("blocked " + e.code); process.exit(1); });',
].join('\n');

async function checkPreflightProvesThatThisMachine(): Promise<void> {
  await assertSandboxAvailable();
}

async function checkSandboxedCommandCannotReachNetwork(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'probe.cjs': NETWORK_PROBE } });
  const result = await runIsolated({ argv: ['node', 'probe.cjs'], cwd: '', root });

  assert.equal(result.ended, 'exit');
  assert.equal(result.exit, 1, result.output);
  assert.match(result.output, /blocked (?:ENETUNREACH|EHOSTUNREACH|ECONNREFUSED|EPERM|EACCES)/v);

  if (platform === 'linux') {
    const interfaces = await runIsolated({ argv: ['cat', '/proc/net/dev'], cwd: '', root });

    assert.doesNotMatch(interfaces.output, /eth|ens|wlan|veth/v);
  }
}

async function checkWriteToProjectPathInside(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/a.txt': 'original\n' } });
  const real = await realpath(root);
  const script = `echo changed > src/a.txt && echo new > src/b.txt && echo tmp > "$TMPDIR/x" && cat ${real}/src/a.txt`;
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', root });

  const text = await readText({ path: 'src/a.txt', root });

  assert.equal(result.exit, 0, result.output);
  assert.equal(result.output, 'changed\n');
  assert.equal(text, 'original\n');
  await assert.rejects(async () => await readText({ path: 'src/b.txt', root }));
}

function buildHomeScript(): string {
  const home = homedir();

  return `ls -A ${home}/.ssh ${home}/.bashrc ${home}/.aws 2>&1; env | sort; touch ${home}/.local/bin/x 2>&1 || echo ro`;
}

function setSecret(context: TestContext): void {
  env['TENET_TEST_SECRET'] = 'leak-me';

  context.after(() => {
    Reflect.deleteProperty(env, 'TENET_TEST_SECRET');
  });
}

function readEnvNames(output: string): readonly string[] {
  const lines = output.split('\n').filter((line) => line.includes('='));

  const names = lines.map((line) => {
    const [name = ''] = line.split('=');

    return name;
  });

  if (platform === 'darwin') {
    return names.filter((name) => !DARWIN_SHELL_VARS.has(name));
  }

  return names;
}

function assertHomeHidden(output: string): void {
  if (platform === 'darwin') {
    assert.match(output, /\.ssh: Operation not permitted/v);

    return;
  }

  assert.match(output, /\.ssh': No such file[^]*\.bashrc': No such file/v);
}

/** The write into the home folder's `.local/bin` was refused, in the way this machine's home folder calls for. */
async function assertWriteRefused(output: string): Promise<void> {
  const refusal = await readWriteRefusal();

  assert.match(output, refusal);
}

const REQUIRED_ENV_NAMES = ['CI', 'EXTRA', 'HOME', 'LANG', 'PATH', 'PWD', 'TMPDIR'] as const;

const ALLOWED_ENV_NAMES: ReadonlySet<string> = new Set([
  ...REQUIRED_ENV_NAMES,
  'CARGO_HOME',
  'GOCACHE',
  'GOMODCACHE',
  'GOPATH',
  'RUSTUP_HOME',
  'UV_CACHE_DIR',
]);

function assertAllowedEnvNames(names: readonly string[]): void {
  const presentNames = new Set(names);
  const hasRequired = REQUIRED_ENV_NAMES.every((name) => presentNames.has(name));
  const unexpected = names.filter((name) => !ALLOWED_ENV_NAMES.has(name));

  assert.ok(hasRequired);
  assert.deepEqual(unexpected, []);
}

async function checkCredentialsOtherHomeFilesAnd(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const script = buildHomeScript();

  setSecret(context);

  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', env: { EXTRA: 'given' }, root });

  assert.doesNotMatch(result.output, /leak-me/v);
  assertHomeHidden(result.output);

  const envNames = readEnvNames(result.output);

  assertAllowedEnvNames(envNames);
  assert.match(result.output, /^CI=1$/mv);
  await assertWriteRefused(result.output);
}

async function checkMachineToolchainsRunInsideSandbox(context: TestContext): Promise<void> {
  const files = {
    'sum.test.mjs': "import test from 'node:test';\nimport assert from 'node:assert';\ntest('sum', () => assert.equal(1 + 1, 2));\n",
  };

  const root = await makeProject({ context, files });
  const nodeRun = await runIsolated({ argv: ['node', '--test', 'sum.test.mjs'], cwd: '', root });

  assert.equal(nodeRun.exit, 0, nodeRun.output);
  assert.match(nodeRun.output, /(?:# pass 1|1 pass)/v);

  const pythonRun = await runIsolated({ argv: ['python3', '-c', 'import json; print(json.dumps({"ok": 1}))'], cwd: '', root });

  assert.equal(pythonRun.exit, 0, pythonRun.output);
  assert.equal(pythonRun.output, '{"ok": 1}\n');
}

function restoreHome(previousHome: string | undefined): void {
  if (previousHome === undefined) {
    Reflect.deleteProperty(env, 'HOME');

    return;
  }

  env['HOME'] = previousHome;
}

async function checkToolchainsRunWhenHomeOverridden(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const fakeHome = await makeProject({ context, files: {} });
  const previousHome = env['HOME'];

  env['HOME'] = fakeHome;

  context.after(() => restoreHome(previousHome));

  const pythonRun = await runIsolated({ argv: ['python3', '-c', 'import json; print(json.dumps({"ok": 2}))'], cwd: '', root });

  assert.equal(pythonRun.exit, 0, pythonRun.output);
  assert.equal(pythonRun.output, '{"ok": 2}\n');
}

void describe('isolation', () => {
  // Clause: The sandbox is tested once before any model request is made.
  void it('the preflight proves that this machine isolates a command', async () => await checkPreflightProvesThatThisMachine());
  // Clause: A sandboxed command has no network.
  void it('a sandboxed command cannot reach the network', async (context) => await checkSandboxedCommandCannotReachNetwork(context));
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a write to the project path inside the sandbox does not change the project', async (context) => await checkWriteToProjectPathInside(context));
  // Clause: The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('credentials, other home files and other environment variables are not visible', async (context) => await checkCredentialsOtherHomeFilesAnd(context));
  // Clause: The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('the machine toolchains run inside the sandbox', async (context) => await checkMachineToolchainsRunInsideSandbox(context));
  // Clause: The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('toolchains on PATH still run when HOME is overridden', async (context) => await checkToolchainsRunWhenHomeOverridden(context));
});
