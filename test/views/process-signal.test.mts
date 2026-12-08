/** A worker stopped by a signal kills the process group of each command it runs before it ends. */
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import { settle } from 'tenet/cases';
import { holdBubblewrap } from './hold-bubblewrap.mts';
import { killHeld } from './kill-held.mts';
import { listMarked } from './list-marked.mts';
import { startProcessWorker, type StartProcessWorkerInput } from './start-process-worker.mts';
import { waitUntil } from './wait-until.mts';

/**
 * The sleep lengths of the three cases. Each names this run of one case: the process list of the machine is searched
 * for it, and another run of the suite on the same machine sleeps for another number.
 */
const ALONE_SECONDS = String(700_000 + process.pid);
const PAIR_SECONDS = String(800_000 + process.pid);
const HELD_SECONDS = String(900_000 + process.pid);

/** Input of one check: the command the worker runs, the processes it starts, and when it is ready for the signal. */
type CheckSignalKillsGroupInput = StartProcessWorkerInput &
  Readonly<{ context: TestContext; count: number; isReady?: () => Promise<boolean>; seconds: string }>;

/** Input of `startHeld`: the same as the check's. */
type StartHeldInput = CheckSignalKillsGroupInput;

/** Input of `readHeld`: the ids read once the command ran all its processes, if it did, and the case's sleep length. */
type ReadHeldInput = Readonly<{ held: readonly number[]; seconds: string }>;

/** The ids read once the command ran all its processes, or, when it never did, those the live worker holds now. */
async function readHeld({ held, seconds }: ReadHeldInput): Promise<readonly number[]> {
  if (held.length > 0) {
    return held;
  }

  return await listMarked(seconds);
}

/** Says whether a case's command reached the point where it is held, which a case without a check always has. */
async function isAtPoint(isReady: CheckSignalKillsGroupInput['isReady']): Promise<boolean> {
  if (isReady === undefined) {
    return true;
  }

  return await isReady();
}

/** Wait until no process of the case is left, for a bounded time, and return those that are still there. */
async function readLeft(seconds: string): Promise<readonly number[]> {
  async function waitForNone(): Promise<void> {
    await waitUntil(async () => {
      const left = await listMarked(seconds);

      return left.length === 0;
    });
  }

  await settle({ run: waitForNone });

  return await listMarked(seconds);
}

/**
 * Start the worker and wait until its command runs all its processes. Teardown kills the worker and the processes it
 * held, read once they all ran, or at teardown while the worker still holds them when they never all ran.
 */
async function startHeld({ commandArguments, context, count, file, isReady, seconds }: StartHeldInput): Promise<ReturnType<typeof startProcessWorker>> {
  const worker = startProcessWorker({ commandArguments, file });
  const held: number[] = [];

  context.after(async () => {
    const pids = await readHeld({ held, seconds });

    worker.kill('SIGKILL');
    await killHeld({ pids, seconds });
  });

  await waitUntil(async () => {
    const running = await listMarked(seconds);
    const isAtStop = await isAtPoint(isReady);

    return running.length === count && isAtStop;
  });

  const started = await listMarked(seconds);

  held.push(...started);

  return worker;
}

/** Checks that SIGTERM to a worker ends it with SIGTERM and leaves none of the processes its command started. */
async function checkSignalKillsGroup(input: CheckSignalKillsGroupInput): Promise<void> {
  const worker = await startHeld(input);

  worker.kill('SIGTERM');

  const ended: readonly unknown[] = await once(worker, 'exit');
  const [, signal] = ended;
  const left = await readLeft(input.seconds);

  assert.equal(signal, 'SIGTERM');
  assert.deepEqual(left, []);
}

/** Checks the signal on a worker whose bubblewrap command is held where the parent-death signal kills only its outer process. */
async function checkHeldBubblewrap(context: TestContext): Promise<void> {
  const held = await holdBubblewrap({ context, seconds: HELD_SECONDS });

  await checkSignalKillsGroup({ ...held, context, count: 2, seconds: HELD_SECONDS });
}

void describe('a worker running a command through the process runner', () => {
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('kills a command that outlives its parent when it is stopped by a signal', async (context) =>
    await checkSignalKillsGroup({ commandArguments: [ALONE_SECONDS], context, count: 1, file: 'sleep', seconds: ALONE_SECONDS }));

  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('kills every process in the command group when it is stopped by a signal', async (context) =>
    await checkSignalKillsGroup({ commandArguments: ['-c', `sleep ${PAIR_SECONDS} & wait`], context, count: 2, file: '/bin/sh', seconds: PAIR_SECONDS }));

  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('kills a bubblewrap child that waits for a parent that the parent-death signal killed', { skip: platform !== 'linux' }, async (context) => await checkHeldBubblewrap(context));
});
