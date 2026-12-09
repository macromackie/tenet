/** No view outlives its run: the view goes however the command ends, and a cancelled run stops its command at once. */
import { strict as assert } from 'node:assert';
import { pid, platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { Effect } from 'effect';
import { createRunIsolated, type ViewKind } from 'tenet/sandbox';
import { makeProject, runTool } from '../sandbox/index.mts';
import { countViewsOf } from './count-views-of.mts';
import { waitUntil } from './wait-until.mts';

const KINDS: readonly ViewKind[] = ['copy', 'overlay'];
const STATE_DIRECTORY = '.tenet';

/** A wall time far beyond any test, so only a cancel can end the command. */
const LONG_WALL_MS = 600_000;
const SHORT_WALL_MS = 300;

/** How long a cancelled run may take to end: the command is stopped at once, not at its wall time. */
const STOP_BOUND_MS = 5_000;

/** Unique sleep argument for this process so polling only matches this test's command. */
const CANCEL_SLEEP = String(607_000 + pid);

/** Input of one check: the kind of view, and the test's context. */
type KindInput = Readonly<{ context: TestContext; kind: ViewKind }>;

/** Says whether a process whose command line holds `pattern` still runs on the host. */
async function isRunning(pattern: string): Promise<boolean> {
  const found = await runTool({ commandArguments: ['-f', pattern], file: 'pgrep' });

  return found.stdout.trim().length > 0;
}

/** Input of `checkEveryEnding`: one check of the suite. */
type CheckEveryEndingInput = KindInput;

/** Checks that a view is removed when its command exits, fails, times out or cannot start, and when it cannot be built. */
async function checkEveryEnding({ context, kind }: CheckEveryEndingInput): Promise<void> {
  const root = await makeProject({ context, files: { 'a.txt': 'a\n' } });
  const runIsolated = createRunIsolated({ stateDirectory: STATE_DIRECTORY, view: kind });

  const runs = [
    { argv: ['true'], cwd: '', root },
    { argv: ['/bin/sh', '-c', 'exit 3'], cwd: '', root },
    { argv: ['sleep', '5'], cwd: '', limits: { wallMs: SHORT_WALL_MS }, root },
    { argv: ['true'], cwd: 'missing', root },
    { argv: ['true'], cwd: '', root, tree: 'missing' },
  ];

  const running = Effect.forEach(runs, (run) => Effect.promise(async () => await runIsolated(run)), { concurrency: 1 });
  const results = await Effect.runPromise(running);
  const endings = results.map((result) => result.ended);
  const left = await countViewsOf(pid);

  assert.deepEqual(endings, ['exit', 'exit', 'timeout', 'spawn', 'spawn']);
  assert.equal(left, 0);
}

/** What a cancelled run ended as, and how long it took to end once cancelled. */
type Cancelled = Readonly<{ elapsed: number; ended: string }>;

/** Input of `runAndCancel`: one check of the suite. */
type RunAndCancelInput = KindInput;

/** Run a long command on a view of the given kind, cancel its job once running, and time its end. */
async function runAndCancel({ context, kind }: RunAndCancelInput): Promise<Cancelled> {
  const root = await makeProject({ context, files: {} });
  const controller = new AbortController();
  const runIsolated = createRunIsolated({ signal: controller.signal, stateDirectory: STATE_DIRECTORY, view: kind });
  const running = runIsolated({ argv: ['sleep', CANCEL_SLEEP], cwd: '', limits: { wallMs: LONG_WALL_MS }, root });

  await waitUntil(async () => (await countViewsOf(pid)) > 0 && (await isRunning(`sleep ${CANCEL_SLEEP}`)));

  const cancelled = performance.now();

  controller.abort();

  const result = await running;

  return { elapsed: performance.now() - cancelled, ended: result.ended };
}

/** Checks that a cancel stops a running command at once, removes its view and leaves no process behind. */
async function checkCancelStopsAtOnce(input: KindInput): Promise<void> {
  const { elapsed, ended } = await runAndCancel(input);
  const left = await countViewsOf(pid);
  const isLeft = await isRunning(`sleep ${CANCEL_SLEEP}`);

  assert.equal(ended, 'timeout');

  const message = `the cancelled run took ${String(elapsed)} ms to end`;

  assert.ok(elapsed < STOP_BOUND_MS, message);
  assert.deepEqual([left, isLeft], [0, false]);
}

/** Input of `checkCancelBeforeStart`: one check of the suite. */
type CheckCancelBeforeStartInput = KindInput;

/** Checks that a run whose job was cancelled before it started runs nothing and makes no view. */
async function checkCancelBeforeStart({ context, kind }: CheckCancelBeforeStartInput): Promise<void> {
  const root = await makeProject({ context, files: {} });
  const signal = AbortSignal.abort();
  const runIsolated = createRunIsolated({ signal, stateDirectory: STATE_DIRECTORY, view: kind });
  const result = await runIsolated({ argv: ['true'], cwd: '', root });
  const left = await countViewsOf(pid);

  assert.equal(result.ended, 'spawn');
  assert.match(result.output, /cancelled before the command started/v);
  assert.equal(left, 0);
}

for (const kind of KINDS) {
  void describe(`a run on the ${kind} view`, { skip: kind === 'overlay' && platform !== 'linux' }, () => {
    // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it('removes its view when the command exits, fails, times out or cannot start', async (context) => await checkEveryEnding({ context, kind }));
    // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it('stops its command at once and removes its view when its job is cancelled', async (context) => await checkCancelStopsAtOnce({ context, kind }));
    // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it('runs nothing when its job was cancelled before it started', async (context) => await checkCancelBeforeStart({ context, kind }));
  });
}
