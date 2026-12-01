/** Waiting for a condition the test polls. */
import { Effect } from 'effect';

/** How often a wait checks again, in milliseconds. */
const POLL_MS = 5;

/** Whether the value is true. */
function isTrue(isMet: boolean): boolean {
  return isMet;
}

/** Input of `waitUntil`. */
export type WaitUntilInput = { readonly isDone: () => boolean };

/** Waits until `isDone` says so. */
export async function waitUntil({ isDone }: WaitUntilInput): Promise<void> {
  const check = Effect.sync(isDone);
  const pause = Effect.sleep(POLL_MS);
  const step = Effect.andThen(pause, check);
  const waiting = Effect.repeat(step, { until: isTrue });

  await Effect.runPromise(waiting);
}
