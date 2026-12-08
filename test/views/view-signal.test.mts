/** A worker stopped by a signal removes its live views and stops their commands before it ends. */
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { makeProject, runTool } from '../sandbox/index.mts';
import { countViewsOf } from './count-views-of.mts';
import { startViewWorker } from './start-view-worker.mts';
import { waitUntil } from './wait-until.mts';

/**
 * How long the test's command sleeps. The number names this run of the test: the process list of the machine is
 * searched for it, and another run of the suite on the same machine sleeps for another number.
 */
const SLEEP_SECONDS = String(600_000 + process.pid);

/** Input of one check: the kind of view, and the test's context. */
type CheckSignalRemovesViewsInput = Readonly<{ context: TestContext; kind: string }>;

async function isSleeping(): Promise<boolean> {
  const found = await runTool({ commandArguments: ['-f', `sleep ${SLEEP_SECONDS}`], file: 'pgrep' });

  return found.stdout.trim().length > 0;
}

async function isStopped(): Promise<boolean> {
  const isLeft = await isSleeping();

  return !isLeft;
}

/**
 * What a worker left behind: its view folders, and whether its command still runs. The kernel ends the processes of a
 * killed sandbox a moment after the kill returns, so the command gets time to go; a command that stays fails the wait.
 */
async function readLeftovers(owner: number): Promise<readonly [number, boolean]> {
  const left = await countViewsOf(owner);

  await waitUntil(async () => await isStopped());

  const isLeft = await isSleeping();

  return [left, isLeft];
}

/** Checks that SIGTERM to a worker with a running command removes the view and the command before the worker ends. */
async function checkSignalRemovesViews({ context, kind }: CheckSignalRemovesViewsInput): Promise<void> {
  const root = await makeProject({ context, files: { 'a.txt': 'a\n' } });
  const worker = startViewWorker({ kind, root, seconds: SLEEP_SECONDS });
  const owner = worker.pid ?? 0;

  await waitUntil(async () => (await countViewsOf(owner)) > 0 && (await isSleeping()));
  worker.kill('SIGTERM');

  const ended: readonly unknown[] = await once(worker, 'exit');
  const [, signal] = ended;
  const leftovers = await readLeftovers(owner);

  assert.equal(signal, 'SIGTERM');
  assert.deepEqual(leftovers, [0, false]);
}

for (const kind of ['copy', 'overlay']) {
  void describe(`a worker running a command on the ${kind} view`, { skip: kind === 'overlay' && platform !== 'linux' }, () => {
    // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
    void it('removes the view and stops the command when it is stopped by a signal', async (context) => await checkSignalRemovesViews({ context, kind }));
  });
}
