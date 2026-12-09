import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Effect, Option, Result } from 'effect';
import { hasHitLimit, makeCgroup, removeCgroup } from './cgroup/index.mts';
import { classifyEnding } from './classify-ending.mts';
import { type PinnedDeps, runWithWarmPool, type WarmContainerPool, type WarmSlot } from './container/index.mts';
import { failSpawn } from './fail-spawn.mts';
import { MAX_PROCESSES, type ResolvedLimits, resolveLimits } from './limits.mts';
import { prepareCommand, type PrepareCommandInput } from './prepare-command.mts';
import { type OutputTail, type ProcessOutcome, readOutputTail, runProcess, type SandboxCommand } from './process/index.mts';

/** Re-exported so `run-with-view.mts` stays within its dependency budget. */
export { listPinnedDeps, type PinnedDeps, type WarmContainerPool, type WarmSlot } from './container/index.mts';
export { resolveLimits } from './limits.mts';

type IsolatedResult = ReturnType<typeof classifyEnding>;
type TrackerPort = Parameters<WarmContainerPool['acquire']>[0]['tracker'];

/**
 * Input of a run on a view that is already built. When `signal` aborts, the command is stopped at once. `onStop` is
 * given the host command that stops the run, such as a container's removal, before the command starts. `onStart` is
 * given the step that kills the command's process group, as soon as the command exists.
 */
type OpenCgroupInput = Omit<PrepareCommandInput, 'cgroup' | 'limits'> &
  Readonly<{
    onStart: (halt: () => Promise<void>) => void;
    onStop: (stop: readonly string[]) => Promise<void>;
    pinnedDeps?: PinnedDeps;
    pool?: WarmContainerPool;
    signal: AbortSignal;
    slot?: WarmSlot;
    tracker?: TrackerPort;
  }>;

type RunInGroupInput = OpenCgroupInput & Pick<PrepareCommandInput, 'cgroup'>;

type ClassifyRunInput = Readonly<{
  cgroup: PrepareCommandInput['cgroup'];
  limits: ResolvedLimits;
  outcome: ProcessOutcome;
  outputFile: string;
  projectRoot: string;
  viewRoot: Option.Option<string>;
}>;

type MapOutputTailInput = Readonly<{ projectRoot: string; tail: OutputTail; viewRoot: Option.Option<string> }>;

function mapOutputTail({ projectRoot, tail, viewRoot }: MapOutputTailInput): OutputTail {
  if (Option.isNone(viewRoot)) {
    return tail;
  }

  return { ...tail, output: tail.output.replaceAll(viewRoot.value, projectRoot) };
}

async function classifyRun({ cgroup, limits, outcome, outputFile, projectRoot, viewRoot }: ClassifyRunInput): Promise<IsolatedResult> {
  const rawTail = await readOutputTail({ file: outputFile, maxBytes: limits.outputBytes });
  const tail = mapOutputTail({ projectRoot, tail: rawTail, viewRoot });
  const limitHit = Option.isSome(cgroup) && (await hasHitLimit({ cgroup: cgroup.value }));

  return classifyEnding({ isLimitHit: limitHit, outcome, tail });
}

type ExecutePreparedInput = Readonly<{
  cgroup: PrepareCommandInput['cgroup'];
  limits: ResolvedLimits;
  onStart: (halt: () => Promise<void>) => void;
  onStop: (stop: readonly string[]) => Promise<void>;
  prepared: Result.Result<SandboxCommand, string>;
  signal: AbortSignal;
  started: number;
  view: PrepareCommandInput['view'];
}>;

async function executePrepared({ cgroup, limits, onStart, onStop, prepared, signal, started, view }: ExecutePreparedInput): Promise<IsolatedResult> {
  if (Result.isFailure(prepared)) {
    return failSpawn({ message: prepared.failure, started });
  }

  await onStop(prepared.success.stop ?? []);

  const outputFile = join(view.layers.directory, 'output.log');
  const outcome = await runProcess({ command: prepared.success, onStart, outputFile, signal, wallMs: limits.wallMs });
  const viewRoot = Option.fromNullishOr(prepared.success.viewRoot);

  return await classifyRun({ cgroup, limits, outcome, outputFile, projectRoot: view.layers.project, viewRoot });
}

/** Run the command, using a warm container slot when applicable, and classify how it ended. */
async function runInGroup({ cgroup, input, onStart, onStop, pinnedDeps, pool, settings, signal, slot, tracker, view }: RunInGroupInput): Promise<IsolatedResult> {
  const started = performance.now();
  const limits = resolveLimits({ limits: input.limits ?? {} });

  async function execute(built: Result.Result<SandboxCommand, string>): Promise<IsolatedResult> {
    return await executePrepared({ cgroup, limits, onStart, onStop, prepared: built, signal, started, view });
  }

  const warmPool = Option.fromUndefinedOr(pool);
  const viewTracker = Option.fromUndefinedOr(tracker);

  const warm = await runWithWarmPool({
    execute,
    input,
    limits,
    pool: warmPool,
    settings,
    signal,
    tracker: viewTracker,
    view,
    ...(pinnedDeps !== undefined && { pinnedDeps }),
    ...(slot !== undefined && { slot }),
  });

  if (Option.isSome(warm)) {
    return warm.value;
  }

  const oneShot = await prepareCommand({ cgroup, input, limits, settings, view });

  return await execute(oneShot);
}

async function openCgroup({ input, settings }: OpenCgroupInput): Promise<RunInGroupInput['cgroup']> {
  if (settings.backend !== 'linux') {
    return Option.none();
  }

  const { memoryBytes } = resolveLimits({ limits: input.limits ?? {} });

  return await makeCgroup({ limits: { memoryBytes, processes: MAX_PROCESSES } });
}

type CloseCgroupInput = Pick<RunInGroupInput, 'cgroup'>;

async function closeCgroup({ cgroup }: CloseCgroupInput): Promise<void> {
  if (Option.isSome(cgroup)) {
    await removeCgroup({ cgroup: cgroup.value });
  }
}

/** Run one command on a built view with the chosen backend, and classify how it ended. The run's group is removed after. */
export async function runInView(input: OpenCgroupInput): Promise<IsolatedResult> {
  const cgroup = await openCgroup(input);
  const run = Effect.promise(async () => await runInGroup({ ...input, cgroup }));
  const cleanup = Effect.promise(async () => await closeCgroup({ cgroup }));
  const ensured = Effect.ensuring(run, cleanup);

  return await Effect.runPromise(ensured);
}
