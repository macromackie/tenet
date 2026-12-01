/** A limiter that runs at most a fixed number of tasks at a time, in the order they asked. */
import { Effect } from 'effect';
import type { RunInput, Limiter } from './types.mts';

/** The default number of jobs that run at once. */
const DEFAULT_MAX_JOBS = 16;

/** Input of `createLimiter`. */
type CreateLimiterInput = { readonly maxJobs?: number };

/**
 * Creates a limiter. The agent runtime itself never limits, so a nested question cannot deadlock. A freed slot is
 * handed straight to the oldest waiting task, so tasks start in the order they called `run` and a later task never
 * takes a slot ahead of an earlier one.
 */
export function createLimiter({ maxJobs = DEFAULT_MAX_JOBS }: CreateLimiterInput): Limiter {
  const permits = Math.max(1, maxJobs);
  const waitingTasks: (() => void)[] = [];
  let running = 0;

  const takeSlot = Effect.callback<true>((resume) => {
    const taken = Effect.succeed(true as const);

    if (running < permits) {
      running += 1;

      resume(taken);

      return;
    }

    waitingTasks.push(() => {
      resume(taken);
    });
  });

  // A freed slot goes to the oldest waiting task, and is given back only when none waits.
  function releaseSlot(): Effect.Effect<void> {
    return Effect.sync(() => {
      const next = waitingTasks.shift();

      if (next === undefined) {
        running -= 1;

        return;
      }

      next();
    });
  }

  // A rejected task rejects `run` with the same error, because the runner rethrows a defect as it was.
  async function run<Value>({ runTask }: RunInput<Value>): Promise<Value> {
    const work = Effect.promise(async () => await runTask());
    const limited = Effect.acquireUseRelease(takeSlot, () => work, () => releaseSlot());

    return await Effect.runPromise(limited);
  }

  return { run };
}
