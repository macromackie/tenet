import { join } from 'node:path';
import { performance } from 'node:perf_hooks';
import { Effect, Option, Result } from 'effect';
import type { Isolated } from '../protocol/index.mts';
import { hasHitLimit, makeCgroup, removeCgroup } from './cgroup/index.mts';
import { classifyEnding } from './classify-ending.mts';
import { failSpawn } from './fail-spawn.mts';
import { MAX_PROCESSES, type ResolvedLimits, resolveLimits } from './limits.mts';
import { prepareCommand, type PrepareCommandInput } from './prepare-command.mts';
import { type OutputTail, type ProcessOutcome, readOutputTail, runProcess } from './process/index.mts';

/**
 * Input of a run on a view that is already built. When `signal` aborts, the command is stopped at once. `onStop` is
 * given the host command that stops the run, such as a container's removal, before the command starts. `onStart` is
 * given the step that kills the command's process group, as soon as the command exists.
 */
type OpenCgroupInput = Omit<PrepareCommandInput, 'cgroup' | 'limits'> &
  Readonly<{ onStart: (halt: () => Promise<void>) => void; onStop: (stop: readonly string[]) => Promise<void>; signal: AbortSignal }>;

type RunInGroupInput = OpenCgroupInput & Pick<PrepareCommandInput, 'cgroup'>;

/** Input of `classifyRun`: the run's control group and limits, what the process did, and the file of its output. */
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

/** Classify a run's end from its outcome, the tail of its output, and whether its control group enforced a limit. */
async function classifyRun({ cgroup, limits, outcome, outputFile, projectRoot, viewRoot }: ClassifyRunInput): Promise<Isolated> {
  const rawTail = await readOutputTail({ file: outputFile, maxBytes: limits.outputBytes });
  const tail = mapOutputTail({ projectRoot, tail: rawTail, viewRoot });
  const limitHit = Option.isSome(cgroup) && (await hasHitLimit({ cgroup: cgroup.value }));

  return classifyEnding({ isLimitHit: limitHit, outcome, tail });
}

/** Run the command, and classify a run whose group saw a memory kill or a refused process as `limit`. */
async function runInGroup({ cgroup, input, onStart, onStop, settings, signal, view }: RunInGroupInput): Promise<Isolated> {
  const started = performance.now();
  const limits = resolveLimits({ limits: input.limits ?? {} });
  const prepared = await prepareCommand({ cgroup, input, limits, settings, view });

  if (Result.isFailure(prepared)) {
    return failSpawn({ message: prepared.failure, started });
  }

  await onStop(prepared.success.stop ?? []);

  const outputFile = join(view.layers.directory, 'output.log');
  const outcome = await runProcess({ command: prepared.success, onStart, outputFile, signal, wallMs: limits.wallMs });
  const viewRoot = Option.fromNullishOr(prepared.success.viewRoot);

  return await classifyRun({
    cgroup,
    limits,
    outcome,
    outputFile,
    projectRoot: view.layers.project,
    viewRoot,
  });
}

/** A control group for a Linux run, when the worker can make one. Other backends limit the run themselves. */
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
export async function runInView(input: OpenCgroupInput): Promise<Isolated> {
  const cgroup = await openCgroup(input);
  const run = Effect.promise(async () => await runInGroup({ ...input, cgroup }));
  const cleanup = Effect.promise(async () => await closeCgroup({ cgroup }));
  const ensured = Effect.ensuring(run, cleanup);

  return await Effect.runPromise(ensured);
}
