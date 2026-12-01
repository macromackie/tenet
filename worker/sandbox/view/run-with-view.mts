import { performance } from 'node:perf_hooks';
import { Effect, Result } from 'effect';
import { settle, type ViewTracker } from '../../cases/index.mts';
import type { Isolated, IsolatedInput } from '../../protocol/index.mts';
import { failSpawn } from '../fail-spawn.mts';
import type { View, ViewKind } from '../overlay/index.mts';
import { readMessage } from '../process/index.mts';
import { runInView } from '../run-in-view.mts';
import type { SandboxSettings } from '../settings.mts';
import { openView } from './open-view.mts';

/** Input of one run on a view of the given kind. When `signal` aborts, the command is stopped at once. */
type RunWithViewInput = Readonly<{
  input: IsolatedInput;
  kind: ViewKind;
  settings: SandboxSettings;
  signal: AbortSignal;
  stateDirectory: string;
  tracker: ViewTracker;
}>;

/** Input of `runOnView`: the run, and the view it runs on. */
type RunOnViewInput = Omit<RunWithViewInput, 'kind' | 'stateDirectory'> & Readonly<{ view: View }>;

/** Run the command on an open view, and remove the view however the run ends. */
async function runOnView({ input, settings, signal, tracker, view }: RunOnViewInput): Promise<Result.Result<Isolated, string>> {
  async function recordStop(stop: readonly string[]): Promise<void> {
    await tracker.setStop({ directory: view.layers.directory, stop });
  }

  function recordHalt(halt: () => Promise<void>): void {
    tracker.setHalt({ directory: view.layers.directory, halt });
  }

  async function runCommand(): Promise<Isolated> {
    return await runInView({ input, onStart: recordHalt, onStop: recordStop, settings, signal, view });
  }

  const run = Effect.tryPromise({ catch: readMessage, try: runCommand });
  const disposing = Effect.promise(async () => await view.dispose());
  const cleaned = Effect.ensuring(run, disposing);
  const ended = Effect.result(cleaned);

  return await Effect.runPromise(ended);
}

/**
 * Run one command on a fresh view of the kind asked for, and remove the view when the command ends, fails, is stopped
 * or throws. A view or start failure ends as `spawn` with the reason in `output`, and so does a run whose job was
 * cancelled before it started.
 */
export async function runWithView({ input, kind, settings, signal, stateDirectory, tracker }: RunWithViewInput): Promise<Isolated> {
  const started = performance.now();

  if (signal.aborted) {
    return failSpawn({ message: 'the job was cancelled before the command started', started });
  }

  async function open(): Promise<View> {
    return await openView({ input, kind, stateDirectory, tracker });
  }

  const opened = await settle({ run: open });

  if (Result.isFailure(opened)) {
    const message = readMessage(opened.failure);

    return failSpawn({ message, started });
  }

  const result = await runOnView({ input, settings, signal, tracker, view: opened.success });

  return Result.getOrElse(result, (message) => failSpawn({ message, started }));
}
