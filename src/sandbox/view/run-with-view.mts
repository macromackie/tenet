import { performance } from 'node:perf_hooks';
import { Effect, Option, Result } from 'effect';
import type { ViewTracker } from '../../cases/index.mts';
import type { Isolated, IsolatedInput } from '../../protocol/index.mts';
import { failSpawn } from '../fail-spawn.mts';
import type { View, ViewKind } from '../overlay/index.mts';
import { readMessage } from '../process/index.mts';
import { listPinnedDeps, type PinnedDeps, runInView, type WarmContainerPool } from '../run-in-view.mts';
import type { SandboxSettings } from '../settings.mts';
import { openView } from './open-view.mts';

/** Input of one run on a view of the given kind. When `signal` aborts, the command is stopped at once. */
type RunWithViewInput = Readonly<{
  input: IsolatedInput;
  kind: ViewKind;
  pool?: WarmContainerPool;
  settings: SandboxSettings;
  signal: AbortSignal;
  stateDirectory: string;
  tracker: ViewTracker;
}>;

/** Input of `runOnView`: the run, and the view it runs on. */
type RunOnViewInput = Omit<RunWithViewInput, 'kind' | 'stateDirectory'> & Readonly<{ pinnedDeps?: PinnedDeps; view: View }>;

/** Run the command on an open view. */
function runOnView({ input, pinnedDeps, pool, settings, signal, tracker, view }: RunOnViewInput): Effect.Effect<Isolated, string> {
  async function recordStop(stop: readonly string[]): Promise<void> {
    await tracker.setStop({ directory: view.layers.directory, stop });
  }

  function recordHalt(halt: () => Promise<void>): void {
    tracker.setHalt({ directory: view.layers.directory, halt });
  }

  async function runCommand(): Promise<Isolated> {
    return await runInView({
      input,
      onStart: recordHalt,
      onStop: recordStop,
      settings,
      signal,
      tracker,
      view,
      ...(pinnedDeps !== undefined && { pinnedDeps }),
      ...(pool !== undefined && { pool }),
    });
  }

  return Effect.tryPromise({ catch: readMessage, try: runCommand });
}

type ResolvePinnedInput = Pick<RunWithViewInput, 'input' | 'kind' | 'settings'> & Readonly<{ hasPool: boolean }>;

function isWarmPoolEligible({ hasPool, input, kind, settings }: ResolvePinnedInput): boolean {
  if (!hasPool || kind !== 'copy' || input.limits?.cpuSeconds !== undefined) {
    return false;
  }

  return settings.backend === 'container' && Option.isSome(settings.image);
}

async function resolvePinnedDeps(input: ResolvePinnedInput): Promise<Option.Option<PinnedDeps>> {
  if (!isWarmPoolEligible(input)) {
    return Option.none();
  }

  const found = await listPinnedDeps({ input: input.input, projectRoot: input.input.root });

  if (found.dirs.length === 0) {
    return Option.none();
  }

  return Option.some(found);
}

type OpenManagedViewInput = Pick<RunWithViewInput, 'input' | 'kind' | 'stateDirectory' | 'tracker'> &
  Readonly<{ pinnedDeps?: PinnedDeps }>;

function openManagedView({ input, kind, pinnedDeps, stateDirectory, tracker }: OpenManagedViewInput): Effect.Effect<View, string> {
  const skippedDirectories = Option.fromUndefinedOr(pinnedDeps).pipe(Option.map(({ dirs }) => new Set(dirs)));

  async function open(): Promise<View> {
    if (Option.isSome(skippedDirectories)) {
      return await openView({ input, kind, skippedDirectories: skippedDirectories.value, stateDirectory, tracker });
    }

    return await openView({ input, kind, stateDirectory, tracker });
  }

  return Effect.tryPromise({ catch: readMessage, try: open });
}

/**
 * Run one command on a fresh view of the kind asked for, and remove the view when the command ends, fails, is stopped
 * or throws. A view or start failure ends as `spawn` with the reason in `output`, and so does a run whose job was
 * cancelled before it started.
 */
export async function runWithView({ input, kind, pool, settings, signal, stateDirectory, tracker }: RunWithViewInput): Promise<Isolated> {
  const started = performance.now();

  if (signal.aborted) {
    return failSpawn({ message: 'the job was cancelled before the command started', started });
  }

  const pinned = await resolvePinnedDeps({ hasPool: pool !== undefined, input, kind, settings });
  const pinnedDeps = Option.getOrUndefined(pinned);
  const opening = openManagedView({ input, kind, stateDirectory, tracker, ...(pinnedDeps !== undefined && { pinnedDeps }) });

  const managed = Effect.acquireUseRelease(
    opening,
    (view) =>
      runOnView({
        input,
        settings,
        signal,
        tracker,
        view,
        ...(pinnedDeps !== undefined && { pinnedDeps }),
        ...(pool !== undefined && { pool }),
      }),
    (view) => Effect.promise(async () => await view.dispose()),
  );

  const ended = Effect.result(managed);
  const result = await Effect.runPromise(ended);

  return Result.getOrElse(result, (message) => failSpawn({ message, started }));
}
