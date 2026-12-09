import { performance } from 'node:perf_hooks';
import { Effect, Option, Result } from 'effect';
import type { ViewTracker } from '../../cases/index.mts';
import type { Isolated, IsolatedInput } from '../../protocol/index.mts';
import { failSpawn } from '../fail-spawn.mts';
import type { View, ViewKind } from '../overlay/index.mts';
import { readMessage } from '../process/index.mts';
import { listPinnedDeps, type PinnedDeps, resolveLimits, runInView, type WarmContainerPool, type WarmSlot } from '../run-in-view.mts';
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
type RunOnViewInput = Omit<RunWithViewInput, 'kind' | 'stateDirectory'> & Readonly<{ pinnedDeps?: PinnedDeps; slot?: WarmSlot; view: View }>;

/** Run the command on an open view. */
function runOnView({ input, pinnedDeps, pool, settings, signal, slot, tracker, view }: RunOnViewInput): Effect.Effect<Isolated, string> {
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
      ...(slot !== undefined && { slot }),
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

type PinnedSlotPlan = Readonly<{
  pinnedDeps?: PinnedDeps;
  pool?: WarmContainerPool;
  slot?: WarmSlot;
}>;

type AcquireSlotForPinnedInput = Readonly<{
  input: IsolatedInput;
  pinnedDeps: PinnedDeps;
  pool: WarmContainerPool;
  settings: SandboxSettings;
  tracker: ViewTracker;
}>;

async function acquireSlotForPinned({ input, pinnedDeps, pool, settings, tracker }: AcquireSlotForPinnedInput): Promise<Result.Result<PinnedSlotPlan, string>> {
  const limits = resolveLimits({ limits: input.limits ?? {} });

  async function tryAcquire(): Promise<Option.Option<WarmSlot>> {
    return await pool.acquire({ limits, pinnedDeps, projectRoot: input.root, settings, tracker });
  }

  const acquiring = Effect.tryPromise({
    catch: readMessage,
    try: tryAcquire,
  });

  const acquired = Effect.result(acquiring);
  const outcome = await Effect.runPromise(acquired);

  if (Result.isFailure(outcome)) {
    return Result.fail(outcome.failure);
  }

  if (Option.isNone(outcome.success)) {
    return Result.succeed({});
  }

  return Result.succeed({ pinnedDeps, pool, slot: outcome.success.value });
}

/**
 * Acquires a warm slot BEFORE skipping pinned dependency directories (`node_modules`, `.venv`). If acquisition yields
 * none, returns an unstripped plan so one-shot execution never runs against a view missing its dependencies.
 */
async function acquirePinnedPlan(input: RunWithViewInput): Promise<Result.Result<PinnedSlotPlan, string>> {
  const { input: isolatedInput, kind, pool, settings, tracker } = input;
  const pinned = await resolvePinnedDeps({ hasPool: pool !== undefined, input: isolatedInput, kind, settings });

  if (Option.isNone(pinned) || pool === undefined) {
    return Result.succeed({ ...(pool !== undefined && { pool }) });
  }

  return await acquireSlotForPinned({ input: isolatedInput, pinnedDeps: pinned.value, pool, settings, tracker });
}

type OpenManagedViewInput = Pick<RunWithViewInput, 'input' | 'kind' | 'stateDirectory' | 'tracker'> & PinnedSlotPlan;

function openManagedView({ input, kind, pinnedDeps, pool, slot, stateDirectory, tracker }: OpenManagedViewInput): Effect.Effect<View, string> {
  const skippedDirectories = Option.fromUndefinedOr(pinnedDeps).pipe(Option.map(({ dirs }) => new Set(dirs)));

  async function open(): Promise<View> {
    if (Option.isSome(skippedDirectories)) {
      return await openView({ input, kind, skippedDirectories: skippedDirectories.value, stateDirectory, tracker });
    }

    return await openView({ input, kind, stateDirectory, tracker });
  }

  const opening = Effect.tryPromise({ catch: readMessage, try: open });

  if (slot === undefined || pool === undefined) {
    return opening;
  }

  return Effect.onError(opening, () => Effect.promise(async () => await pool.release({ isReusable: true, slot })));
}

type RunPlannedViewInput = RunWithViewInput & Readonly<{ plan: PinnedSlotPlan; started: number }>;

async function runPlannedView({ input, kind, plan, settings, signal, started, stateDirectory, tracker }: RunPlannedViewInput): Promise<Isolated> {
  const opening = openManagedView({ ...plan, input, kind, stateDirectory, tracker });

  const managed = Effect.acquireUseRelease(
    opening,
    (view) => runOnView({ ...plan, input, settings, signal, tracker, view }),
    (view) => Effect.promise(async () => await view.dispose()),
  );

  const settled = Effect.result(managed);
  const result = await Effect.runPromise(settled);

  return Result.getOrElse(result, (message) => failSpawn({ message, started }));
}

/**
 * Run one command on a fresh view of the kind asked for, and remove the view when the command ends, fails, is stopped
 * or throws. A view or start failure ends as `spawn` with the reason in `output`, and so does a run whose job was
 * cancelled before it started.
 */
export async function runWithView(runInput: RunWithViewInput): Promise<Isolated> {
  const started = performance.now();

  if (runInput.signal.aborted) {
    return failSpawn({ message: 'the job was cancelled before the command started', started });
  }

  const planResult = await acquirePinnedPlan(runInput);

  if (Result.isFailure(planResult)) {
    return failSpawn({ message: planResult.failure, started });
  }

  return await runPlannedView({ ...runInput, plan: planResult.success, started });
}
