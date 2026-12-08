/** A limiter that runs at most a fixed number of tasks at a time, in the order they asked. */
import { Deferred, Effect, Semaphore } from 'effect';
import type { Limiter, RunInput } from './types.mts';

/** The default number of jobs that run at once. */
const DEFAULT_MAX_JOBS = 16;

/** Input of `createLimiter`. */
type CreateLimiterInput = { readonly maxJobs?: number };

/** Value written when one queued caller hands its turn to the next. */
const TURN_READY = Effect.succeed(true as const);

/** One caller's turn in the limiter's FIFO queue. */
type Turn = {
  readonly release: () => void;
  readonly releaseEffect: Effect.Effect<void>;
  readonly wait: Effect.Effect<true>;
};

/** A turn that is already ready, which the first caller awaits. */
function makeReadyTurn(): Deferred.Deferred<true> {
  const ready = Deferred.makeUnsafe<true>();

  Deferred.doneUnsafe(ready, TURN_READY);

  return ready;
}

/**
 * Creates a limiter. The agent runtime itself never limits, so a nested question cannot deadlock. Each caller waits
 * for every earlier caller to take a semaphore permit and start before asking for one itself, so tasks start in the
 * order they called `run` and a later task never takes a freed permit ahead of an earlier waiter.
 */
export function createLimiter({ maxJobs = DEFAULT_MAX_JOBS }: CreateLimiterInput): Limiter {
  const permits = Math.max(1, maxJobs);
  const semaphore = Semaphore.makeUnsafe(permits);
  let tail = makeReadyTurn();

  function takeTurn(): Turn {
    const previous = tail;
    const own = Deferred.makeUnsafe<true>();

    tail = own;

    function release(): void {
      Deferred.doneUnsafe(own, TURN_READY);
    }

    const wait = Deferred.await(previous);

    const releaseEffect = Effect.sync(() => {
      release();
    });

    return { release, releaseEffect, wait };
  }

  // A rejected task rejects `run` with the same error, because the runner rethrows a defect as it was.
  async function run<Value>({ runTask }: RunInput<Value>): Promise<Value> {
    const turn = takeTurn();

    async function startTask(): Promise<Value> {
      const pending = runTask();

      turn.release();

      return await pending;
    }

    const work = Effect.promise(async () => await startTask());
    const guarded = semaphore.withPermits(1)(work);
    const queued = Effect.andThen(turn.wait, guarded);
    const ordered = Effect.ensuring(queued, turn.releaseEffect);

    return await Effect.runPromise(ordered);
  }

  return { run };
}
