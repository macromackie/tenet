import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { makeProject } from './make-project.mts';
import { runTool } from './run-tool.mts';
import { runIsolated } from './test-sandbox.mts';

const SHORT_WALL_MS = 1_500;
const LARGE_OUTPUT_LINES = 20_000;
const SMALL_CAP = 100;
/** The default output cap: 64 KiB. */
const DEFAULT_OUTPUT_BYTES = 65_536;

async function countSleepers(marker: string): Promise<number> {
  const found = await runTool({ commandArguments: ['-eo', 'args'], file: 'ps' });

  return found.stdout.split('\n').filter((line) => line.includes(marker)).length;
}

async function checkTimeoutEndsRunAndKills(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const marker = '987.123';
  const script = `sleep ${marker} & (sleep ${marker} &) ; sleep ${marker}`;
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', limits: { wallMs: SHORT_WALL_MS }, root });

  const sleepers = await countSleepers(marker);

  assert.equal(result.ended, 'timeout');
  assert.equal(result.exit, null);
  assert.ok(result.ms >= SHORT_WALL_MS);
  assert.equal(sleepers, 0);
}

async function checkCommandOverItsCpuLimit(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const result = await runIsolated({ argv: ['/bin/sh', '-c', 'while :; do :; done'], cwd: '', limits: { cpuSeconds: 1 }, root });

  assert.equal(result.ended, 'limit');
  assert.equal(result.exit, null);
}

async function checkOutputOverCapIsCut(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const lineCount = String(LARGE_OUTPUT_LINES);
  const script = `i=0; while [ $i -lt ${lineCount} ]; do echo "line $i"; echo "err $i" >&2; i=$((i+1)); done; echo last`;
  const result = await runIsolated({ argv: ['/bin/sh', '-c', script], cwd: '', root });

  const size = Buffer.byteLength(result.output);

  assert.equal(result.ended, 'exit');
  assert.equal(result.exit, 0);
  assert.equal(result.truncated, true);
  assert.ok(size <= DEFAULT_OUTPUT_BYTES);
  assert.match(result.output, /line 19999\nerr 19999\nlast\n$/v);
}

async function checkCustomCapKeepsTailWithout(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const script = String.raw`printf 'head\033[31mred\r\n'; head -c 500 /dev/zero | tr '\0' 'x'; printf '\ttail\a\n'`;
  const result = await runIsolated({ argv: ['/bin/bash', '-c', script], cwd: '', limits: { outputBytes: SMALL_CAP }, root });
  const hasTail = result.output.endsWith('x\ttail\n');
  const size = Buffer.byteLength(result.output);

  assert.equal(result.truncated, true);
  assert.ok(hasTail);
  assert.ok(size <= SMALL_CAP);
}

async function checkControlCharactersOtherThanNewline(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const script = String.raw`printf 'a\033b\r\nc\td\n'`;
  const small = await runIsolated({ argv: ['/bin/bash', '-c', script], cwd: '', root });

  assert.equal(small.output, 'ab\nc\td\n');
  assert.equal(small.truncated, false);
}

async function checkEditThatDoesNotApply(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: { 'src/a.txt': 'one\n' } });
  const edits = [{ find: 'one', path: 'src/a.txt', replace: 'two' }, { find: 'missing', path: 'src/a.txt', replace: 'x' }];
  const result = await runIsolated({ argv: ['echo', 'the command ran'], cwd: '', edits, root });

  assert.equal(result.ended, 'spawn');
  assert.equal(result.exit, null);
  assert.match(result.output, /^edit 2 in "src\/a.txt": target "missing" was not found/v);
  assert.doesNotMatch(result.output, /the command ran/v);
}

async function checkMissingWorkingFolderOrProgram(context: TestContext): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const noFolder = await runIsolated({ argv: ['true'], cwd: 'nowhere', root });
  const noProgram = await runIsolated({ argv: ['no-such-program-here'], cwd: '', root });

  assert.equal(noFolder.ended, 'spawn');
  assert.equal(noProgram.ended, 'exit');
  assert.equal(noProgram.exit, 127);
}

void describe('limits', () => {
  // Clause: A command that exceeds a time, memory or process limit ends as an error.
  void it('a timeout ends the run and kills the whole process tree', async (context) => await checkTimeoutEndsRunAndKills(context));
  // Clause: A command that exceeds a time, memory or process limit ends as an error.
  void it('a command over its CPU limit ends as limit', async (context) => await checkCommandOverItsCpuLimit(context));
  // Clause: Output beyond the cap is cut to its tail and is never treated as a failure.
  void it('output over the cap is cut to its tail and the command still holds', async (context) => await checkOutputOverCapIsCut(context));
  // Clause: Output beyond the cap is cut to its tail and is never treated as a failure.
  void it('a custom cap keeps the tail without control characters', async (context) => await checkCustomCapKeepsTailWithout(context));
  // Clause: Output beyond the cap is cut to its tail and is never treated as a failure.
  void it('control characters other than newline and tab are removed', async (context) => await checkControlCharactersOtherThanNewline(context));
  // Clause: Edits and trees are applied to the view and never to the project.
  void it('an edit that does not apply ends the run before the command starts', async (context) => await checkEditThatDoesNotApply(context));
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a missing working folder or program ends as an error, not as violated', async (context) => await checkMissingWorkingFolderOrProgram(context));
});
