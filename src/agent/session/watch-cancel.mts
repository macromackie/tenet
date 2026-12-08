/** Stopping a running job when its cancel scope aborts. */
import { Option } from 'effect';
import type { ActiveJob } from './active-job.mts';
import { CANCELLED } from './cancel-scope.mts';

/** Input of `watchCancel`. `signal` is the scope the job started in, if any. */
type WatchCancelInput = { readonly job: ActiveJob; readonly signal: Option.Option<AbortSignal> };

/**
 * Fails the job as `cancelled` once `signal` aborts, or at once when it already has, which stops it. Returns what stops
 * the watch when the job ends.
 */
export function watchCancel({ job, signal }: WatchCancelInput): () => void {
  const watching = new AbortController();

  function stop(): void {
    job.fail({ failure: CANCELLED });
  }

  for (const scope of Option.toArray(signal)) {
    if (scope.aborted) {
      stop();
    }

    scope.addEventListener('abort', () => {
      stop();
    }, { once: true, signal: watching.signal });
  }

  function stopWatching(): void {
    watching.abort();
  }

  return stopWatching;
}
