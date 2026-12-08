/** Tests of the generic `read` and `run` tools, on a temporary project and with a fake sandbox. */
import { strict as assert } from 'node:assert';
import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { describe, it } from 'node:test';
import { createReadTool, createRunTool } from 'tenet/agent';
import type { Isolated, IsolatedInput, Tool } from 'tenet/protocol';
import { CallLog, makeTempFolder } from './support/index.mts';

const LINE_INDEXES = [...Array.from({ length: 500 }).keys()];
const LONG_LINES = LINE_INDEXES.map((index) => `line ${String(index + 1)} needle`);

/** Each file of the test project and its content. */
const PROJECT_FILES = [
  ['src/a.ts', 'export const a = 1;\nexport const b = 2;\n'],
  ['src/long.txt', LONG_LINES.join('\n')],
  ['.git/config', 'KEY=secret'],
  ['.env', 'KEY=secret'],
  ['src/.env.local', 'KEY=secret'],
  ['.tenet/state.json', 'KEY=secret'],
  ['contracts/refunds/assets/cases/empty.json', 'KEY=secret'],
] as const;

type WriteFilesInput = { readonly root: string };

/** Writes each project file into its folder. */
async function writeFiles({ root }: WriteFilesInput): Promise<void> {
  for (const [path, content] of PROJECT_FILES) {
    const file = join(root, path);
    const folder = dirname(file);

    // oxlint-disable-next-line no-await-in-loop -- Files are written in order, each into its folder.
    await mkdir(folder, { recursive: true });
    // oxlint-disable-next-line no-await-in-loop -- Files are written in order, each into its folder.
    await writeFile(file, content, 'utf-8');
  }
}

/** Writes the project files under a new root and a link to a file outside the project, and returns its `read` tool. */
async function makeProject(): Promise<Tool> {
  const root = await makeTempFolder();
  const outside = await makeTempFolder();
  const secret = join(outside, 'secret.txt');

  await writeFiles({ root });

  const link = join(root, 'src/link.txt');
  const stateDirectory = join(root, '.tenet');

  await writeFile(secret, 'KEY=secret', 'utf-8');
  await symlink(secret, link);

  return createReadTool({ root, stateDirectory });
}

type CallToolInput = { readonly arguments: object; readonly tool: Tool };

/** Calls a tool that returns text. */
async function callTool({ arguments: given, tool }: CallToolInput): Promise<string> {
  const output = await tool.execute({ arguments: given });

  assert.ok(typeof output === 'string');

  return output;
}

/** Each refused path and the reason it is refused. */
const REFUSALS = new Map([
  ['../secret.txt', 'is outside the project'],
  ['/etc/passwd', 'is outside the project'],
  ['.git/config', 'is inside .git'],
  ['.env', 'is an environment file'],
  ['src/.env.local', 'is an environment file'],
  ['.tenet/state.json', 'is inside the state directory'],
  ['src/link.txt', 'is outside the project'],
  ['contracts/refunds/assets/cases/empty.json', 'is inside an assets/cases folder'],
  ['contracts/refunds/assets/cases', 'is inside an assets/cases folder'],
]);

/** Clause: keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise (the refusals of read). */
async function checkReadRefusals(): Promise<void> {
  const read = await makeProject();

  for (const [path, reason] of REFUSALS) {
    // oxlint-disable-next-line no-await-in-loop -- Each refusal is checked alone.
    const output = await callTool({ arguments: { path }, tool: read });
    const refused = output.includes(reason) && !output.includes('KEY=');

    assert.ok(refused, path);
  }

  const listed = await callTool({ arguments: { glob: '**/*' }, tool: read });
  const searched = await callTool({ arguments: { pattern: 'secret|KEY' }, tool: read });
  const files = listed.split('\n');

  assert.deepEqual([files, searched], [['src/a.ts', 'src/long.txt'], 'no match']);
}

/** Clause: keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise (the limits of read). */
async function checkReadLimits(): Promise<void> {
  const read = await makeProject();
  const page = await callTool({ arguments: { path: 'src/long.txt' }, tool: read });
  const range = await callTool({ arguments: { end_line: 2, path: 'src/a.ts', start_line: 2 }, tool: read });
  const found = await callTool({ arguments: { glob: 'src/*.txt', pattern: 'needle' }, tool: read });
  const [lines, matches] = [page.split('\n'), found.split('\n')];
  const empty = read.execute({ arguments: {} });

  assert.deepEqual([lines.length, lines[0], lines[400], range], [401, 'src/long.txt, lines 1 to 400 of 500', '400: line 400 needle', 'src/a.ts, lines 2 to 2 of 3\n2: export const b = 2;']);
  assert.deepEqual([matches.length, matches[0], matches[100]], [101, 'src/long.txt:1: line 1 needle', '(more than 100 matches; narrow the pattern or the glob)']);
  await assert.rejects(empty, /give a path, a glob or a pattern/v);
}

/** A sandbox answer with 9003 characters of output. */
const LONG_RUN: Isolated = { ended: 'exit', exit: 1, ms: 12, output: `${'x'.repeat(9_000)}END`, truncated: false };

type RunToolFake = { readonly calls: CallLog<IsolatedInput>; readonly run: Tool };

/** A `run` tool with scope `lib`, over a sandbox that logs each call and answers `LONG_RUN`. */
function buildRunTool(): RunToolFake {
  const calls = new CallLog<IsolatedInput>();

  async function runIsolated(input: IsolatedInput): Promise<Isolated> {
    calls.record(input);

    return await Promise.resolve(LONG_RUN);
  }

  const run = createRunTool({ root: '/project', runIsolated, scope: 'lib' });

  return { calls, run };
}

/** Clause: keepers/a-keeper-has-five-tools-read-run-write-ask-and-raise (run on the project only). */
async function checkRunTool(): Promise<void> {
  const { calls, run } = buildRunTool();
  const onScope = await callTool({ arguments: { argv: ['npm', 'test'] }, tool: run });
  const inFolder = await callTool({ arguments: { argv: ['npm', 'test'], cwd: 'lib/sub' }, tool: run });
  const outside = await callTool({ arguments: { argv: ['ls'], cwd: '..' }, tool: run });
  const named = run.execute({ arguments: { argv: ['ls'], case: 'empty-batch' } });
  const tail = onScope.startsWith('exit 1 (exit) in 12 ms, output cut to its end\n') && onScope.endsWith('END') && onScope.length < 8_100;
  const head = inFolder.slice(0, 13);
  const seen = [tail, head, outside, calls.readEntries()];

  assert.deepEqual(seen, [
    true,
    'exit 1 (exit)',
    '.. is outside the project',
    [
      { argv: ['npm', 'test'], cwd: 'lib', limits: { wallMs: 30_000 }, root: '/project', scope: 'lib' },
      { argv: ['npm', 'test'], cwd: 'lib/sub', limits: { wallMs: 30_000 }, root: '/project', scope: 'lib' },
    ],
  ]);
  await assert.rejects(named, /do not match the run schema/v);
}

void describe('agent tools', () => {
  void it('read refuses paths outside the project, .git, the state directory, assets/cases, .env files and links out', async () => await checkReadRefusals());
  void it('read returns at most 400 lines and a search at most 100 matches', async () => await checkReadLimits());
  void it('run passes the command to the sandbox on the project only and returns the exit and the tail', async () => await checkRunTool());
});
