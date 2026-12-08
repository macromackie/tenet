/** Recording progress updates emitted by an `Engine` command during tests. */
import type { ProgressSink, ProgressUpdate } from 'tenet/engine';

/** Recorded progress collector and its `ProgressSink` callback. */
type ProgressRecorder = Readonly<{
  sink: ProgressSink;
  updates: readonly ProgressUpdate[];
}>;

/** Input of `createProgressRecorder`. */
type CreateProgressRecorderInput = Readonly<{
  onUpdate?: (update: ProgressUpdate) => void;
}>;

/** Creates a `ProgressSink` that collects every emitted `ProgressUpdate` and optionally runs `onUpdate`. */
export function createProgressRecorder({ onUpdate }: CreateProgressRecorderInput = {}): ProgressRecorder {
  const updates: ProgressUpdate[] = [];

  function recordUpdate(update: ProgressUpdate): void {
    updates.push(update);

    if (onUpdate !== undefined) {
      onUpdate(update);
    }
  }

  return { sink: recordUpdate, updates };
}
