/** Merging a `FoldHandle`'s accumulated changes, answer, patch, funnel, failures, cost, and cancel notice into a `Report`. */
import type { Failure, Report } from '../../report/index.mts';
import type { FoldHandle, FoldSnapshot } from './types.mts';

/** Notice added when a command was cancelled. */
const CANCELLED_NOTICE = 'The command was cancelled. Tenet kept what finished before it stopped.';

/** Input of `reportInto`. */
type ReportIntoInput = Readonly<{ fold: FoldHandle; report: Report }>;

type MergeFailuresInput = Readonly<{
  existingFailure?: Failure;
  existingNotices: readonly string[];
  failures: readonly Failure[];
  isCancelled: boolean;
}>;

type MergedFailures = Readonly<{ failure?: Failure; notices: readonly string[] }>;
type AttachOptionalsInput = Readonly<{ base: Report; failure?: Failure; snapshot: FoldSnapshot }>;
type ReportSnapshotInput = Readonly<{ base: Report; snapshot: FoldSnapshot }>;

function collectFailureNotices({
  existingFailure,
  existingNotices,
  failures,
  isCancelled,
}: MergeFailuresInput): readonly string[] {
  const [firstFailure, ...restFailures] = failures;
  const notices: string[] = [...existingNotices];

  if (firstFailure !== undefined && existingFailure !== undefined) {
    notices.push(existingFailure.message);
  }

  for (const extra of restFailures) {
    notices.push(extra.message);
  }

  if (isCancelled) {
    notices.push(CANCELLED_NOTICE);
  }

  return notices;
}

function mergeFailures(input: MergeFailuresInput): MergedFailures {
  const notices = collectFailureNotices(input);
  const chosen = input.failures[0] ?? input.existingFailure;

  if (chosen === undefined) {
    return { notices };
  }

  return { failure: chosen, notices };
}

function attachAnswer({ base, snapshot }: ReportSnapshotInput): Report {
  if (snapshot.answer === undefined) {
    return base;
  }

  return { ...base, answer: snapshot.answer };
}

function attachPatch({ base, snapshot }: ReportSnapshotInput): Report {
  if (snapshot.patch === undefined) {
    return base;
  }

  return { ...base, patch: snapshot.patch };
}

function attachFunnel({ base, snapshot }: ReportSnapshotInput): Report {
  if (snapshot.funnel === undefined) {
    return base;
  }

  return { ...base, funnel: snapshot.funnel };
}

function attachOptionals({ base, failure, snapshot }: AttachOptionalsInput): Report {
  const withAnswer = attachAnswer({ base, snapshot });
  const withPatch = attachPatch({ base: withAnswer, snapshot });
  const withFunnel = attachFunnel({ base: withPatch, snapshot });

  if (failure === undefined) {
    return withFunnel;
  }

  return { ...withFunnel, failure };
}

type MergeReportFailuresInput = Readonly<{ report: Report; snapshot: FoldSnapshot }>;
type BuildSummaryInput = Readonly<{ costUsd: number; report: Report; snapshot: FoldSnapshot }>;

function buildMergedSummary({ costUsd, report, snapshot }: BuildSummaryInput): Report['summary'] {
  if (snapshot.stages !== undefined && snapshot.stages.length > 0) {
    return { ...report.summary, cost_usd: costUsd, stages: snapshot.stages };
  }

  return { ...report.summary, cost_usd: costUsd };
}

function mergeReportFailures({ report, snapshot }: MergeReportFailuresInput): MergedFailures {
  if (report.failure === undefined) {
    return mergeFailures({
      existingNotices: report.notices,
      failures: snapshot.failures,
      isCancelled: snapshot.isCancelled,
    });
  }

  return mergeFailures({
    existingFailure: report.failure,
    existingNotices: report.notices,
    failures: snapshot.failures,
    isCancelled: snapshot.isCancelled,
  });
}

/** Merges `fold`'s accumulated state into `report`. */
export function reportInto({ fold, report }: ReportIntoInput): Report {
  const snapshot = fold.readSnapshot();
  const costUsd = fold.sumCostUsd();
  const changes = [...report.changes, ...snapshot.changes];
  const merged = mergeReportFailures({ report, snapshot });

  const summary = buildMergedSummary({ costUsd, report, snapshot });

  const base: Report = {
    ...report,
    changes,
    notices: merged.notices,
    summary,
  };

  if (merged.failure === undefined) {
    return attachOptionals({ base, snapshot });
  }

  return attachOptionals({ base, failure: merged.failure, snapshot });
}
