/** `tenet review <question> <key>`: applies an answer and re-examines a modified clause when a model is available. */
import { Option, Result } from 'effect';
import type { Contract } from '../../contracts/index.mts';
import type { ClauseSelection, Request } from '../../protocol/index.mts';
import type { Failure, Report } from '../../report/index.mts';
import { finishReport, listOpenQuestions, type ReportedJob, runReportedJob } from '../close/index.mts';
import {
  buildContextReport,
  hasModelAccess,
  type ProjectContext,
  reloadProjectContracts,
} from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import type { ProgressSink } from '../types.mts';
import { applyAnswerToDisk } from './build-answer-changes.mts';
import { findQuestionOwner } from './find-question-owner.mts';

/** Input of `runAnswerCommand`. */
type RunAnswerInput = Readonly<{
  context: ProjectContext;
  key: string;
  question: string;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type ExamineChangedInput = Readonly<{
  clauseId: string;
  context: ProjectContext;
  contract: Contract;
  report: Report;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type CheckReexamineInput = Readonly<{
  clause: Option.Option<string>;
  context: ProjectContext;
  directory: string;
  report: Report;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type ApplyAnswerInput = RunAnswerInput & Readonly<{ report: Report }>;
type FinishOpenQuestionsInput = Readonly<{ context: ProjectContext; report: Report }>;

async function runClauseExamination({
  clauseId,
  context,
  contract,
  report,
  signal,
  sink,
}: ExamineChangedInput): Promise<Result.Result<Report, Failure>> {
  if (!hasModelAccess({ context })) {
    const step = {
      command: 'tenet scan',
      why: 'Set OPENROUTER_API_KEY so the keeper sits the exam on the changed clause.',
    };

    return Result.succeed({ ...report, next: [...report.next, step] });
  }

  // ast-grep-ignore: object-from-entries-typescript -- The protocol request keeps ClauseSelection as a plain object.
  const clauses: ClauseSelection = Object.fromEntries([[contract.name, [clauseId]]]);

  const request: Request<'examine'> = {
    contracts: [contract],
    job: 'examine',
    payload: { clauses, sharpen: false },
    protocol: 1,
    root: context.project.root,
    settings: context.settings,
    state_dir: context.project.state.path,
  };

  const job: ReportedJob = { command: 'review', coveredNames: new Set(), names: new Set([contract.name]), request };

  return await runReportedJob({ context, job, report, signal, sink });
}

async function attachRemainingQuestions({ context, report }: FinishOpenQuestionsInput): Promise<Result.Result<Report, Failure>> {
  const finalLoaded = await reloadProjectContracts({ context });

  if (Result.isFailure(finalLoaded)) {
    const docFailure = buildDocumentFailure({ problem: finalLoaded.failure });

    return Result.fail(docFailure);
  }

  const openResult = await listOpenQuestions({ contracts: finalLoaded.success.contracts, root: context.project.root });

  if (Result.isFailure(openResult)) {
    const docFailure = buildDocumentFailure({ problem: openResult.failure });

    return Result.fail(docFailure);
  }

  const open = openResult.success;

  return Result.succeed({ ...report, questions: open, summary: { ...report.summary, questions: open.length } });
}

type RunClauseDirectoryInput = Readonly<{
  clauseId: string;
  context: ProjectContext;
  directory: string;
  report: Report;
  signal: AbortSignal;
  sink: ProgressSink;
}>;

type ApplyOwnerAnswerInput = ApplyAnswerInput & Readonly<{ directory: string }>;

async function runClauseInDirectory({
  clauseId,
  context,
  directory,
  report,
  signal,
  sink,
}: RunClauseDirectoryInput): Promise<Result.Result<Report, Failure>> {
  const afterResult = await reloadProjectContracts({ context });

  if (Result.isFailure(afterResult)) {
    const docFailure = buildDocumentFailure({ problem: afterResult.failure });

    return Result.fail(docFailure);
  }

  const freshContract = afterResult.success.contracts.find(
    (contract) => contract.dir === directory && contract.clauses.some((found) => found.id === clauseId),
  );

  if (freshContract === undefined) {
    return Result.succeed(report);
  }

  return await runClauseExamination({ clauseId, context, contract: freshContract, report, signal, sink });
}

async function runExaminationIfChanged({
  clause,
  context,
  directory,
  report,
  signal,
  sink,
}: CheckReexamineInput): Promise<Result.Result<Report, Failure>> {
  if (Option.isNone(clause)) {
    return Result.succeed(report);
  }

  return await runClauseInDirectory({ clauseId: clause.value, context, directory, report, signal, sink });
}

async function applyOwnerAnswer({
  context,
  directory,
  key,
  question,
  report,
  signal,
  sink,
}: ApplyOwnerAnswerInput): Promise<Result.Result<Report, Failure>> {
  const appliedResult = await applyAnswerToDisk({
    by: context.environment.person ?? '',
    directory,
    id: question,
    key,
    on: context.environment.today,
    root: context.project.root,
  });

  if (Result.isFailure(appliedResult)) {
    return Result.fail(appliedResult.failure);
  }

  const updatedReport: Report = { ...report, changes: [...report.changes, ...appliedResult.success.changes] };

  const examinedResult = await runExaminationIfChanged({
    clause: appliedResult.success.clause,
    context,
    directory,
    report: updatedReport,
    signal,
    sink,
  });

  if (Result.isFailure(examinedResult)) {
    return Result.fail(examinedResult.failure);
  }

  return await attachRemainingQuestions({ context, report: examinedResult.success });
}

async function applyAnswerCommand(input: ApplyAnswerInput): Promise<Result.Result<Report, Failure>> {
  const { context, question } = input;
  const ownerResult = await findQuestionOwner({ id: question, loaded: context.loaded, root: context.project.root });

  if (Result.isFailure(ownerResult)) {
    return Result.fail(ownerResult.failure);
  }

  return await applyOwnerAnswer({ ...input, directory: ownerResult.success.dir });
}

/** Runs `tenet review <question> <key>`: applies the answer and re-examines a modified clause if a model is available. */
export async function runAnswerCommand(input: RunAnswerInput): Promise<Report> {
  const startedMs = Date.now();
  const report = buildContextReport({ command: 'review', context: input.context });
  const outcome = await applyAnswerCommand({ ...input, report });

  return finishReport({ outcome, report, startedMs });
}
