/** Waiting for a condition the test polls, with a bounded timeout so hangs fail fast with a clear diagnostic. */
import { Data, Effect } from 'effect';

/** How often a wait checks again, in milliseconds. */
const POLL_MS = 5;

/** Default upper bound before `waitUntil` fails fast instead of hitting Bun's 30s test timeout. */
const DEFAULT_TIMEOUT_MS = 5_000;

class WaitUntilTimeout extends Data.TaggedError('WaitUntilTimeout')<{
  readonly label: string;
  readonly message: string;
  readonly timeoutMs: number;
}> {}

/** Whether the value is true. */
function isTrue(isMet: boolean): boolean {
  return isMet;
}

/** Input of `waitUntil`. */
type WaitUntilInput = {
  readonly isDone: () => boolean;
  readonly label?: string;
  readonly timeoutMs?: number;
};

/** Waits until `isDone` returns true, or throws a clear diagnostic if `timeoutMs` elapses first. */
export async function waitUntil({ isDone, label = 'condition', timeoutMs = DEFAULT_TIMEOUT_MS }: WaitUntilInput): Promise<void> {
  const deadline = Date.now() + timeoutMs;

  function isDoneBeforeDeadline(): boolean {
    if (isDone()) {
      return true;
    }

    if (Date.now() >= deadline) {
      const message = `waitUntil timed out after ${JSON.stringify(timeoutMs)} ms waiting for ${JSON.stringify(label)}`;

      throw new WaitUntilTimeout({ label, message, timeoutMs });
    }

    return false;
  }

  const check = Effect.sync(() => isDoneBeforeDeadline());
  const pause = Effect.sleep(POLL_MS);
  const step = Effect.andThen(pause, check);
  const waiting = Effect.repeat(step, { until: isTrue });

  await Effect.runPromise(waiting);
}
