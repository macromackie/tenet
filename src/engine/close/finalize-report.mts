/** Assembling the finalized `Report` after settling contracts and closing settled questions. */
import { Result } from 'effect';
import type { Failure, QuestionReport, Report } from '../../report/index.mts';
import { addConclusion } from '../add-conclusion.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import { type FoldHandle, type FoldSnapshot, reportInto } from '../fold/index.mts';
import type { SettledContracts } from '../settle-contracts.mts';
import { appendProjectVerdicts } from '../verdicts/index.mts';
import { buildReportPieces } from './build-report-pieces.mts';
import { listOpenQuestions } from './list-open-questions.mts';
import { recordSpentBudget } from './record-spent-budget.mts';

type ProjectInventory = FoldHandle['context']['loaded'];
type Contract = ProjectInventory['contracts'][number];

/** Input of `finalizeClosedReport`. */
type FinalizeClosedReportInput = Readonly<{
  after: ProjectInventory;
  fold: FoldHandle;
  names: ReadonlySet<string>;
  report: Report;
  settled: SettledContracts;
  snapshot: FoldSnapshot;
  spent: boolean;
}>;

type HasRaisedInput = Readonly<{ contract: Contract; raisedQuestionKeys: ReadonlySet<string> }>;

type ApplyBudgetInput = Readonly<{
  fold: FoldHandle;
  report: Report;
  settled: SettledContracts;
  snapshot: FoldSnapshot;
  spent: boolean;
}>;

type AssembleReportInput = Readonly<{
  after: ProjectInventory;
  fold: FoldHandle;
  notices: readonly string[];
  questions: readonly QuestionReport[];
  report: Report;
  settled: SettledContracts;
  snapshot: FoldSnapshot;
}>;

function hasRaisedQuestion({ contract, raisedQuestionKeys }: HasRaisedInput): boolean {
  const prefix = `${contract.name}\0`;

  for (const key of raisedQuestionKeys) {
    if (key.startsWith(prefix)) {
      return true;
    }
  }

  return false;
}

function resolveBudgetNotices({ fold, report, settled, snapshot, spent }: ApplyBudgetInput): readonly string[] {
  if (!spent) {
    return report.notices;
  }

  return recordSpentBudget({
    budget: fold.context.settings.budget_usd,
    contracts: settled.contracts,
    fold,
    isCancelled: snapshot.isCancelled,
    notices: report.notices,
  });
}

type ListCoveredQuestionsInput = Readonly<{
  after: ProjectInventory;
  fold: FoldHandle;
  names: ReadonlySet<string>;
  snapshot: FoldSnapshot;
}>;

async function buildFinalReport({
  after,
  fold,
  notices,
  questions,
  report,
  settled,
  snapshot,
}: AssembleReportInput): Promise<Report> {
  const pieces = await buildReportPieces({
    after,
    context: fold.context,
    contracts: settled.contracts,
    pieces: snapshot.pieces,
  });

  const populated: Report = {
    ...report,
    contracts: settled.contracts,
    notices,
    pieces,
    project: { ...report.project, contracts: after.contracts.length },
    questions,
  };

  const merged = reportInto({ fold, report: populated });

  return addConclusion({ report: merged });
}

async function listCoveredQuestions({
  after,
  fold,
  names,
  snapshot,
}: ListCoveredQuestionsInput): Promise<Result.Result<readonly QuestionReport[], Failure>> {
  const coveredContracts = after.contracts.filter(
    (contract) => names.has(contract.name) || hasRaisedQuestion({ contract, raisedQuestionKeys: snapshot.raisedQuestionKeys }),
  );

  const questionsResult = await listOpenQuestions({ contracts: coveredContracts, root: fold.context.project.root });

  if (Result.isFailure(questionsResult)) {
    const failure = buildDocumentFailure({ problem: questionsResult.failure });

    return Result.fail(failure);
  }

  return Result.succeed(questionsResult.success);
}

/** Lists covered open questions, records spent-budget notices, appends verdicts, and concludes the report. */
export async function finishClosedReport({
  after,
  fold,
  names,
  report,
  settled,
  snapshot,
  spent,
}: FinalizeClosedReportInput): Promise<Result.Result<Report, Failure>> {
  const questionsResult = await listCoveredQuestions({ after, fold, names, snapshot });

  if (Result.isFailure(questionsResult)) {
    return Result.fail(questionsResult.failure);
  }

  const notices = resolveBudgetNotices({ fold, report, settled, snapshot, spent });
  const saved = await appendProjectVerdicts({ context: fold.context, lines: settled.lines });

  if (Result.isFailure(saved)) {
    return Result.fail(saved.failure);
  }

  const concluded = await buildFinalReport({
    after,
    fold,
    notices,
    questions: questionsResult.success,
    report,
    settled,
    snapshot,
  });

  return Result.succeed(concluded);
}
