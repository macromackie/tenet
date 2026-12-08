/** Running one reported job in-process and closing its fold into a report. */
import { Result } from 'effect';
import type { Request } from '../../protocol/index.mts';
import type { Command, Failure, Report } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import { createFold, type FoldHandle } from '../fold/index.mts';
import { runEngineJob } from '../run-engine-job.mts';
import type { ProgressSink } from '../types.mts';
import { closeJobReport } from './close-job-report.mts';
import { readProjectVerdicts } from './read-project-verdicts.mts';

/** Specification of one job to run and report. */
export type ReportedJob = Readonly<{
  command: Command;
  coveredNames: ReadonlySet<string>;
  names: ReadonlySet<string>;
  request: Request;
}>;

/** Input of `runReportedJob`. */
type RunReportedJobInput = Readonly<{
  context: ProjectContext;
  job: ReportedJob;
  report: Report;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type CollectNamesInput = Readonly<{ fold: FoldHandle; job: ReportedJob }>;

function collectReportedNames({ fold, job }: CollectNamesInput): ReadonlySet<string> {
  const snapshot = fold.readSnapshot();

  if (fold.isBudgetSpent()) {
    return new Set([...job.names, ...snapshot.touchedContractNames, ...job.coveredNames]);
  }

  return new Set([...job.names, ...snapshot.touchedContractNames]);
}

/** Runs one job in-process and closes its report, omitting undecided ready clauses unless the budget was spent. */
export async function runReportedJob({
  context,
  job,
  report,
  signal,
  sink,
}: RunReportedJobInput): Promise<Result.Result<Report, Failure>> {
  const verdictsResult = await readProjectVerdicts({ context });

  if (Result.isFailure(verdictsResult)) {
    return Result.fail(verdictsResult.failure);
  }

  const fold = createFold({ command: job.command, context, loaded: context.loaded });

  await runEngineJob({ fold, request: job.request, signal, sink });

  const names = collectReportedNames({ fold, job });

  return await closeJobReport({
    fold,
    missing: { kind: 'omit' },
    names,
    report,
    verdicts: verdictsResult.success,
  });
}
