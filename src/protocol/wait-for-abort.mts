/** Resolving an `Effect` once an `AbortSignal` fires, cleaning up its listener if interrupted first. */
import { Effect } from 'effect';

/** Input of `waitForAbort`. */
type WaitForAbortInput = Readonly<{ signal: AbortSignal }>;

/** Completes once `signal` aborts, removing the listener automatically if the effect is interrupted first. */
export function waitForAbort({ signal }: WaitForAbortInput): Effect.Effect<void> {
  return Effect.callback((resume) => {
    if (signal.aborted) {
      resume(Effect.void);

      return;
    }

    const listening = new AbortController();

    signal.addEventListener(
      'abort',
      () => {
        resume(Effect.void);
      },
      { once: true, signal: listening.signal },
    );

    return Effect.sync(() => {
      listening.abort();
    });
  });
}
