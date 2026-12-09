/** Runs one copy-view command inside an acquired warm container slot, releasing or removing the slot afterward. */
import { Option, Result } from 'effect';
import { settle, type ViewTracker } from '../../cases/index.mts';
import type { Isolated, IsolatedInput } from '../../protocol/index.mts';
import type { ResolvedLimits } from '../limits.mts';
import type { View } from '../overlay/index.mts';
import type { SandboxCommand } from '../process/index.mts';
import type { SandboxSettings } from '../settings.mts';
import { type CopyViewMount, NO_PINNED_DEPS, type PinnedDeps, type WarmContainerPool, type WarmSlot } from './constants.mts';
import { prepareWarmCommand } from './prepare-warm-command.mts';

/** Input of `runWithWarmPool`. */
type RunWithWarmPoolInput = Readonly<{
  execute: (prepared: Result.Result<SandboxCommand, string>) => Promise<Isolated>;
  input: IsolatedInput;
  limits: ResolvedLimits;
  pinnedDeps?: PinnedDeps;
  pool: Option.Option<WarmContainerPool>;
  settings: SandboxSettings;
  signal: AbortSignal;
  slot?: WarmSlot;
  tracker: Option.Option<ViewTracker>;
  view: View;
}>;

type RunAcquiredSlotInput = Readonly<{
  execute: (prepared: Result.Result<SandboxCommand, string>) => Promise<Isolated>;
  input: IsolatedInput;
  mount: CopyViewMount;
  pool: WarmContainerPool;
  signal: AbortSignal;
  slot: WarmSlot;
  view: View;
}>;

async function runAcquiredSlot({ execute, input, mount, pool, signal, slot, view }: RunAcquiredSlotInput): Promise<Isolated> {
  async function runAttempt(): Promise<Isolated> {
    const prepared = await prepareWarmCommand({ input, mount, slot, view });

    return await execute(prepared);
  }

  const outcome = await settle({ run: runAttempt });
  const isReusable = Result.isSuccess(outcome) && outcome.success.ended === 'exit' && !signal.aborted;

  await pool.release({ isReusable, slot });

  if (Result.isFailure(outcome)) {
    throw outcome.failure;
  }

  return outcome.success;
}

type ResolveSlotInput = Readonly<{
  limits: ResolvedLimits;
  pinnedDeps: PinnedDeps;
  pool: WarmContainerPool;
  projectRoot: string;
  settings: SandboxSettings;
  slot?: WarmSlot;
  tracker: ViewTracker;
}>;

async function resolveSlot({ limits, pinnedDeps, pool, projectRoot, settings, slot, tracker }: ResolveSlotInput): Promise<Option.Option<WarmSlot>> {
  if (slot === undefined) {
    return await pool.acquire({ limits, pinnedDeps, projectRoot, settings, tracker });
  }

  return Option.some(slot);
}

/**
 * Attempts to run a copy-view container command in a warm slot from `pool`. Returns `Option.none()` when no warm slot
 * applies so the caller falls back to one-shot `prepareCommand`.
 */
export async function runWithWarmPool({ execute, input, limits, pinnedDeps = NO_PINNED_DEPS, pool, settings, signal, slot, tracker, view }: RunWithWarmPoolInput): Promise<Option.Option<Isolated>> {
  if (Option.isNone(pool) || Option.isNone(tracker)) {
    return Option.none();
  }

  if (settings.backend !== 'container' || view.mount.kind !== 'copy') {
    return Option.none();
  }

  const acquired = await resolveSlot({ limits, pinnedDeps, pool: pool.value, projectRoot: view.layers.project, settings, ...(slot !== undefined && { slot }), tracker: tracker.value });

  if (Option.isNone(acquired)) {
    return Option.none();
  }

  const result = await runAcquiredSlot({ execute, input, mount: view.mount, pool: pool.value, signal, slot: acquired.value, view });

  return Option.some(result);
}
