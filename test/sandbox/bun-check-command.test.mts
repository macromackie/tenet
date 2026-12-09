/** Compiled Bun single-binary check rewriting (`BUN_BE_BUN=1`) and read-only sandbox access to the binary. */
import { strict as assert } from 'node:assert';
import { mkdir, mkdtemp, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, it, type TestContext } from 'node:test';
import { Effect, Option } from 'effect';
import {
  buildLinuxCommand,
  buildMacosCommand,
  buildSeatbeltProfile,
  type CommandPlan,
  isCompiledBunBinary,
  resolveCheckCommand,
  type ResolvedCheckCommand,
  type SandboxSettings,
} from 'tenet/sandbox';

const COMPILED_BINARY = '/Users/scott/bin/tenet';
const PLAIN_BUN = '/Users/scott/.local/share/mise/installs/bun/1.4.5/bin/bun';
const PLAIN_NODE = '/usr/local/bin/node';
const MKDIR_CONCURRENCY = 3;

const TEST_LIMITS = {
  memoryBytes: 1_073_741_824,
  outputBytes: 65_536,
  wallMs: 120_000,
} as const;

type MakeWorkspaceInput = Readonly<{ context: TestContext; prefix: string }>;
type Workspace = Readonly<{ home: string; root: string; scratch: string; viewRoot: string }>;
type MakeSettingsInput = Readonly<{ backend: SandboxSettings['backend']; home: string }>;

type MakePlanInput = Readonly<{
  backend: SandboxSettings['backend'];
  projectRoot: string;
  resolved: ResolvedCheckCommand;
  workspace: Workspace;
}>;

type HasSequenceInput = Readonly<{ sequence: readonly string[]; values: readonly string[] }>;

async function makeWorkspace({ context, prefix }: MakeWorkspaceInput): Promise<Workspace> {
  const tempRoot = tmpdir();
  const fullPrefix = join(tempRoot, prefix);
  const root = await mkdtemp(fullPrefix);

  context.after(async () => {
    await rm(root, { force: true, recursive: true });
  });

  const home = join(root, 'home');
  const viewRoot = join(root, 'view');
  const scratch = join(root, 'scratch');

  const creating = Effect.forEach(
    [home, viewRoot, scratch],
    (folder) => Effect.promise(async () => await mkdir(folder, { recursive: true })),
    { concurrency: MKDIR_CONCURRENCY, discard: true },
  );

  await Effect.runPromise(creating);

  return { home, root, scratch, viewRoot };
}

function makeSettings({ backend, home }: MakeSettingsInput): SandboxSettings {
  return {
    backend,
    docker: {},
    home,
    image: Option.none(),
    path: '/usr/bin:/bin',
  };
}

function makePlan({ backend, projectRoot, resolved, workspace }: MakePlanInput): CommandPlan {
  return {
    argv: resolved.argv,
    cgroup: Option.none(),
    cwd: '',
    env: resolved.env,
    filesList: Option.none(),
    limits: TEST_LIMITS,
    projectRoot,
    readableFiles: resolved.readableFiles,
    scratch: workspace.scratch,
    settings: makeSettings({ backend, home: workspace.home }),
    view: { kind: 'copy', root: workspace.viewRoot },
  };
}

function isSequenceAt(input: HasSequenceInput & Readonly<{ start: number }>): boolean {
  for (let offset = 0; offset < input.sequence.length; offset += 1) {
    if (input.values[input.start + offset] !== input.sequence[offset]) {
      return false;
    }
  }

  return true;
}

function hasSequence({ sequence, values }: HasSequenceInput): boolean {
  const limit = values.length - sequence.length;

  for (let start = 0; start <= limit; start += 1) {
    if (isSequenceAt({ sequence, start, values })) {
      return true;
    }
  }

  return false;
}

function checkCompiledBinaryDetection(): void {
  const cases = [
    { execPath: COMPILED_BINARY, expected: true, isBun: true },
    { execPath: '/usr/local/bin/tenet-tool', expected: true, isBun: true },
    { execPath: PLAIN_BUN, expected: false, isBun: true },
    { execPath: 'C:/tools/bun.exe', expected: false, isBun: true },
    { execPath: PLAIN_NODE, expected: false, isBun: true },
    { execPath: COMPILED_BINARY, expected: false, isBun: false },
  ] as const;

  for (const entry of cases) {
    const actual = isCompiledBunBinary({ execPath: entry.execPath, isBun: entry.isBun });

    assert.equal(actual, entry.expected, entry.execPath);
  }
}

async function checkCompiledBunRewritesNodeChecks(): Promise<void> {
  const nodeResolved = await resolveCheckCommand({
    argv: ['node', 'checks/rule.mjs', '--flag'],
    env: { EXISTING: 'yes' },
    execPath: COMPILED_BINARY,
    isBun: true,
  });

  const bunResolved = await resolveCheckCommand({
    argv: ['bun', 'checks/rule.ts', '--flag'],
    env: { EXISTING: 'yes' },
    execPath: COMPILED_BINARY,
    isBun: true,
  });

  assert.deepEqual(nodeResolved, {
    argv: [COMPILED_BINARY, 'checks/rule.mjs', '--flag'],
    env: { BUN_BE_BUN: '1', EXISTING: 'yes' },
    readableFiles: [COMPILED_BINARY],
  });
  assert.deepEqual(bunResolved, {
    argv: [COMPILED_BINARY, 'checks/rule.ts', '--flag'],
    env: { BUN_BE_BUN: '1', EXISTING: 'yes' },
    readableFiles: [COMPILED_BINARY],
  });
}

async function checkNodeTestFlagRewritesToBunTest(): Promise<void> {
  const compiled = await resolveCheckCommand({
    argv: ['node', '--test', 'foo.test.mjs'],
    execPath: COMPILED_BINARY,
    isBun: true,
  });

  const plainBunWithoutNode = await resolveCheckCommand({
    argv: ['node', '--test', 'foo.test.mjs'],
    execPath: PLAIN_BUN,
    hasNodeOnPath: false,
    isBun: true,
  });

  assert.deepEqual(compiled, {
    argv: [COMPILED_BINARY, 'test', 'foo.test.mjs'],
    env: { BUN_BE_BUN: '1' },
    readableFiles: [COMPILED_BINARY],
  });
  assert.deepEqual(plainBunWithoutNode, {
    argv: [PLAIN_BUN, 'test', 'foo.test.mjs'],
    env: { BUN_BE_BUN: '1' },
    readableFiles: [PLAIN_BUN],
  });
}

async function checkNonNodeAndPlainRuntimesStayUntouched(): Promise<void> {
  const python = await resolveCheckCommand({
    argv: ['python3', '-c', 'print(1)'],
    env: { EXTRA: '1' },
    execPath: COMPILED_BINARY,
    isBun: true,
  });

  const plainNode = await resolveCheckCommand({ argv: ['node', 'check.mjs'], execPath: PLAIN_NODE, isBun: false });
  const plainBunWithNode = await resolveCheckCommand({ argv: ['node', 'check.mjs'], execPath: PLAIN_BUN, hasNodeOnPath: true, isBun: true });
  const plainBunWithoutNode = await resolveCheckCommand({ argv: ['node', 'check.mjs'], execPath: PLAIN_BUN, hasNodeOnPath: false, isBun: true });

  assert.deepEqual(python, { argv: ['python3', '-c', 'print(1)'], env: { EXTRA: '1' }, readableFiles: [] });
  assert.deepEqual(plainNode, { argv: ['node', 'check.mjs'], env: {}, readableFiles: [] });
  assert.deepEqual(plainBunWithNode, { argv: ['node', 'check.mjs'], env: {}, readableFiles: [] });
  assert.deepEqual(plainBunWithoutNode, { argv: [PLAIN_BUN, 'check.mjs'], env: { BUN_BE_BUN: '1' }, readableFiles: [PLAIN_BUN] });
}

async function checkLinuxBwrapBindsBinaryReadOnly(context: TestContext): Promise<void> {
  const workspace = await makeWorkspace({ context, prefix: 'tenet-bwrap-bun-' });
  const resolved = await resolveCheckCommand({ argv: ['node', 'checks/foo.mjs'], execPath: '/opt/custom/tenet', isBun: true });
  const plan = makePlan({ backend: 'linux', projectRoot: '/project', resolved, workspace });
  const command = await buildLinuxCommand(plan);
  const hasBind = hasSequence({ sequence: ['--ro-bind', '/opt/custom/tenet', '/opt/custom/tenet'], values: command.commandArguments });
  const hasEnv = hasSequence({ sequence: ['--setenv', 'BUN_BE_BUN', '1'], values: command.commandArguments });
  const tail = command.commandArguments.slice(-2);

  assert.equal(hasBind, true);
  assert.equal(hasEnv, true);
  assert.deepEqual(tail, ['/opt/custom/tenet', 'checks/foo.mjs']);
}

function checkSeatbeltProfileLiteralRule(): void {
  const profile = buildSeatbeltProfile({
    hidden: [],
    readable: ['/Users/scott/.local/bin'],
    readableFiles: [COMPILED_BINARY],
    writable: ['/private/tmp/view'],
  });

  assert.match(profile, /\(allow file-read-data [^\n]*\(literal "\/Users\/scott\/bin\/tenet"\)\)/v);
  assert.doesNotMatch(profile, /\(subpath "\/Users\/scott\/bin"\)/v);
}

async function writeFakeBinary(workspace: Workspace): Promise<Readonly<{ binaryPath: string; realBinary: string }>> {
  const binaryPath = join(workspace.root, 'tenet-bin');

  await writeFile(binaryPath, '');

  const realBinary = await realpath(binaryPath);

  return { binaryPath, realBinary };
}

async function checkMacosCommandGrantsBinaryReadAccess(context: TestContext): Promise<void> {
  const workspace = await makeWorkspace({ context, prefix: 'tenet-seatbelt-bun-' });
  const { binaryPath, realBinary } = await writeFakeBinary(workspace);
  const resolved = await resolveCheckCommand({ argv: ['node', 'checks/foo.mjs'], execPath: binaryPath, isBun: true });
  const plan = makePlan({ backend: 'macos', projectRoot: workspace.viewRoot, resolved, workspace });
  const command = await buildMacosCommand(plan);
  const generatedProfile = command.commandArguments[1] ?? '';
  const hasBinaryRule = generatedProfile.includes(`(literal "${realBinary}")`);
  const tail = command.commandArguments.slice(-2);

  assert.deepEqual([command.env['BUN_BE_BUN'], hasBinaryRule, tail], ['1', true, [binaryPath, 'checks/foo.mjs']]);
}

void describe('compiled Bun check command resolution', () => {
  // Clause (sandbox): Every command that a keeper, the gate or the lead runs on project code is run in the sandbox.
  void it('distinguishes compiled Bun single-binaries from plain bun and node interpreters', () => {
    checkCompiledBinaryDetection();
  });
  // Clause (sandbox): Every command that a keeper, the gate or the lead runs on project code is run in the sandbox.
  void it('rewrites node checks to the compiled Bun binary with BUN_BE_BUN=1', async () => {
    await checkCompiledBunRewritesNodeChecks();
  });
  // Clause (sandbox): Every command that a keeper, the gate or the lead runs on project code is run in the sandbox.
  void it('translates node --test checks to Bun test subcommand when rewriting to Bun', async () => {
    await checkNodeTestFlagRewritesToBunTest();
  });
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('leaves non-node commands and plain runtimes with node on PATH untouched', async () => {
    await checkNonNodeAndPlainRuntimesStayUntouched();
  });
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('binds the compiled binary read-only in Linux bwrap arguments', async (context) => {
    await checkLinuxBwrapBindsBinaryReadOnly(context);
  });
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('adds a literal read-only rule for the compiled binary in macOS Seatbelt profiles', () => {
    checkSeatbeltProfileLiteralRule();
  });
  // Clause (sandbox): The sandbox hides the home folder, except toolchains and package caches, which are read-only.
  void it('propagates BUN_BE_BUN=1 and the resolved binary path in macOS sandbox commands', async (context) => {
    await checkMacosCommandGrantsBinaryReadAccess(context);
  });
});
