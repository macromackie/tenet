/** Finalizing a command report with any top-level failure and measured elapsed milliseconds. */
import { Result } from 'effect';
import type { Failure, Report } from '../../report/index.mts';

/** Input of `finishReport`. */
type FinishReportInput = Readonly<{
  outcome: Result.Result<Report, Failure>;
  report: Report;
  startedMs: number;
}>;

type ReportOnlyInput = Readonly<{ report: Report }>;

function collectFailureNotices({ report }: ReportOnlyInput): readonly string[] {
  if (report.failure === undefined) {
    return [...report.notices];
  }

  return [...report.notices, report.failure.message];
}

/** Finalizes a report by attaching any top-level failure (demoting any earlier failure to a notice) and elapsed ms. */
export function finishReport({ outcome, report, startedMs }: FinishReportInput): Report {
  const elapsed = Date.now() - startedMs;
  const rounded = Math.round(elapsed);
  const durationMs = Math.max(0, rounded);

  if (Result.isSuccess(outcome)) {
    return {
      ...outcome.success,
      summary: { ...outcome.success.summary, duration_ms: durationMs },
    };
  }

  const notices = collectFailureNotices({ report });

  return {
    ...report,
    failure: outcome.failure,
    notices,
    summary: { ...report.summary, duration_ms: durationMs },
  };
}
