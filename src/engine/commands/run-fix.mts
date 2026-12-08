/** `tenet fix [target]`: repairs known cached violations for a target contract, path, or the whole project. */
import { Option, Result } from 'effect';
import type { Request } from '../../protocol/index.mts';
import type { Failure, Report } from '../../report/index.mts';
import { buildStep } from '../build-step.mts';
import { finishReport, type ReportedJob, runReportedJob } from '../close/index.mts';
import { buildContextReport, type ProjectContext } from '../context/index.mts';
import type { ProgressSink } from '../types.mts';
import { findViolatedTargets, type FixTarget } from './find-violated-targets.mts';

/** Input of `runFixCommand`. */
type RunFixInput = Readonly<{
  context: ProjectContext;
  signal: AbortSignal;
  sink: ProgressSink;
  target?: string;
}>;

type ExecuteFixInput = RunFixInput & Readonly<{ report: Report }>;

type RunTargetsInput = Readonly<{
  context: ProjectContext;
  fixes: readonly FixTarget[];
  report: Report;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type AttachCheckNextInput = Readonly<{ report: Report }>;
type ReadFixesTargetInput = Readonly<{ context: ProjectContext; target: Option.Option<string> }>;

function attachCheckNextIfApplied({ report }: AttachCheckNextInput): Report {
  const hasApplied = report.patch?.files.some((file) => file.outcome !== 'left_alone') ?? false;

  if (hasApplied) {
    const step = buildStep({ command: 'tenet check', why: 'Confirm that every contract still holds.' });

    return { ...report, next: [...report.next, step] };
  }

  return report;
}

async function runFixOnTargets({
  context,
  fixes,
  report,
  signal,
  sink,
}: RunTargetsInput): Promise<Result.Result<Report, Failure>> {
  const request: Request<'fix'> = {
    contracts: context.loaded.contracts,
    job: 'fix',
    payload: { targets: fixes },
    protocol: 1,
    root: context.project.root,
    settings: context.settings,
    state_dir: context.project.state.path,
  };

  const targetNames = fixes.map((fixed) => fixed.contract);
  const job: ReportedJob = { command: 'fix', coveredNames: new Set(), names: new Set(targetNames), request };
  const repaired = await runReportedJob({ context, job, report, signal, sink });

  if (Result.isFailure(repaired)) {
    return Result.fail(repaired.failure);
  }

  const nextReport = attachCheckNextIfApplied({ report: repaired.success });

  return Result.succeed(nextReport);
}

async function readFixesForTarget({ context, target }: ReadFixesTargetInput): Promise<Result.Result<readonly FixTarget[], Failure>> {
  if (Option.isNone(target)) {
    return await findViolatedTargets({ context });
  }

  return await findViolatedTargets({ context, target: target.value });
}

async function executeFix({ context, report, signal, sink, target }: ExecuteFixInput): Promise<Result.Result<Report, Failure>> {
  const targetOption = Option.fromUndefinedOr(target);
  const fixesResult = await readFixesForTarget({ context, target: targetOption });

  if (Result.isFailure(fixesResult)) {
    return Result.fail(fixesResult.failure);
  }

  if (fixesResult.success.length === 0) {
    const step = buildStep({ command: 'tenet check', why: 'No violated clause is known here. Run a check first.' });

    return Result.succeed({ ...report, next: [...report.next, step] });
  }

  return await runFixOnTargets({ context, fixes: fixesResult.success, report, signal, sink });
}

/** Runs `tenet fix [target]`: repairs known cached violations for `target` or the whole project. */
export async function runFixCommand(input: RunFixInput): Promise<Report> {
  const startedMs = Date.now();
  const report = buildContextReport({ command: 'fix', context: input.context });
  const outcome = await executeFix({ ...input, report });

  return finishReport({ outcome, report, startedMs });
}
