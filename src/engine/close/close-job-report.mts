/** Closing a job's fold into a settled `Report`: settling clauses, closing questions, caching verdicts, and notices. */
import { Result } from 'effect';
import type { ProjectInventory } from '../../contracts/index.mts';
import type { Failure, Report } from '../../report/index.mts';
import { reloadProjectContracts } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import type { FoldHandle, FoldSnapshot } from '../fold/index.mts';
import { type MissingPolicy, settleContracts, type SettledContracts } from '../settle-contracts.mts';
import type { Verdicts } from '../verdicts/index.mts';
import { closeSettledQuestions } from './close-settled-questions.mts';
import { finishClosedReport } from './finalize-report.mts';

/** Input of `closeJobReport`. */
type CloseJobReportInput = Readonly<{
  fold: FoldHandle;
  missing: MissingPolicy;
  names: ReadonlySet<string>;
  report: Report;
  verdicts: Verdicts;
}>;

type PickMissingInput = Readonly<{ isBudgetSpent: boolean; isCancelled: boolean; missing: MissingPolicy }>;
type CloseQuestionsInput = Readonly<{ fold: FoldHandle; settled: SettledContracts; snapshot: FoldSnapshot }>;

type SettleReloadedInput = Readonly<{
  after: ProjectInventory;
  fold: FoldHandle;
  missing: MissingPolicy;
  names: ReadonlySet<string>;
  report: Report;
  verdicts: Verdicts;
}>;

type AfterSettleInput = Readonly<{
  after: ProjectInventory;
  fold: FoldHandle;
  names: ReadonlySet<string>;
  report: Report;
  settled: SettledContracts;
  snapshot: FoldSnapshot;
  spent: boolean;
}>;

function pickMissingPolicy({ isBudgetSpent, isCancelled, missing }: PickMissingInput): MissingPolicy {
  if (isCancelled) {
    return { kind: 'omit' };
  }

  if (isBudgetSpent) {
    return { kind: 'unverified', reason: 'budget' };
  }

  return missing;
}

async function closeQuestionsForSettled({
  fold,
  settled,
  snapshot,
}: CloseQuestionsInput): Promise<Result.Result<void, Failure>> {
  const closedResult = await closeSettledQuestions({
    contracts: settled.contracts,
    raisedQuestionKeys: snapshot.raisedQuestionKeys,
    root: fold.context.project.root,
  });

  if (Result.isFailure(closedResult)) {
    const failure = buildDocumentFailure({ problem: closedResult.failure });

    return Result.fail(failure);
  }

  for (const closed of closedResult.success) {
    fold.record({ action: closed.action, path: closed.path, what: closed.what });
  }

  return Result.void;
}

async function closeAndFinalize({
  after,
  fold,
  names,
  report,
  settled,
  snapshot,
  spent,
}: AfterSettleInput): Promise<Result.Result<Report, Failure>> {
  const closed = await closeQuestionsForSettled({ fold, settled, snapshot });

  if (Result.isFailure(closed)) {
    return Result.fail(closed.failure);
  }

  return await finishClosedReport({ after, fold, names, report, settled, snapshot, spent });
}

async function settleReloadedProject({
  after,
  fold,
  missing,
  names,
  report,
  verdicts,
}: SettleReloadedInput): Promise<Result.Result<Report, Failure>> {
  const snapshot = fold.readSnapshot();
  const spent = fold.isBudgetSpent();
  const unsettled = pickMissingPolicy({ isBudgetSpent: spent, isCancelled: snapshot.isCancelled, missing });

  const settledResult = await settleContracts({
    context: fold.context,
    decisions: snapshot.decisions,
    loaded: after,
    missing: unsettled,
    names,
    verdicts,
  });

  if (Result.isFailure(settledResult)) {
    const failure = buildDocumentFailure({ problem: settledResult.failure });

    return Result.fail(failure);
  }

  return await closeAndFinalize({ after, fold, names, report, settled: settledResult.success, snapshot, spent });
}

/**
 * Finishes a job's report from the reloaded contracts on disk: settles clauses, closes questions whose clause holds
 * again, lists open questions, handles spent-budget reporting, appends cacheable verdicts, and computes summary + next.
 */
export async function closeJobReport({
  fold,
  missing,
  names,
  report,
  verdicts,
}: CloseJobReportInput): Promise<Result.Result<Report, Failure>> {
  const afterResult = await reloadProjectContracts({ context: fold.context });

  if (Result.isFailure(afterResult)) {
    const failure = buildDocumentFailure({ problem: afterResult.failure });

    return Result.fail(failure);
  }

  return await settleReloadedProject({ after: afterResult.success, fold, missing, names, report, verdicts });
}
