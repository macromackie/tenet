/** `tenet` (home screen): map rows, catch rate, script share, open questions, and missing sandbox notices. */
import { Option, Result } from 'effect';
import type { Failure, Report, Summary } from '../../report/index.mts';
import { listOpenQuestions, readProjectVerdicts } from '../close/index.mts';
import { computeRates, type Rates } from '../compute-rates.mts';
import { buildContextReport, type ProjectContext } from '../context/index.mts';
import { buildDocumentFailure } from '../failure/index.mts';
import { buildHomeNext } from './build-home-next.mts';
import { findMissingSandboxNotices } from './find-missing-sandbox.mts';
import { type HomeRows, measureHomeRows } from './measure-home-rows.mts';

/** Input of `runHomeCommand`. */
type RunHomeInput = Readonly<{ context: ProjectContext }>;

type FillHomeInput = Readonly<{ context: ProjectContext; report: Report }>;
type AttachSummaryInput = Readonly<{ base: Summary; questions: number; rates: Rates }>;
type AssembleHomeInput = Readonly<{ context: ProjectContext; report: Report; rows: HomeRows }>;
type FinalizeHomeInput = AssembleHomeInput & Readonly<{ rates: Rates }>;
type CollectEarlierInput = Readonly<{ base: Report }>;

type AttachCatchRateInput = Readonly<{ base: Summary; catchRate: Option.Option<number> }>;

function attachCatchRate({ base, catchRate }: AttachCatchRateInput): Summary {
  if (Option.isSome(catchRate)) {
    return { ...base, catch_rate: catchRate.value };
  }

  return base;
}

function buildHomeSummary({ base, questions, rates }: AttachSummaryInput): Summary {
  const withQuestions: Summary = { ...base, questions };
  const withCatch = attachCatchRate({ base: withQuestions, catchRate: rates.catchRate });

  if (Option.isSome(rates.scriptShare)) {
    return { ...withCatch, script_share: rates.scriptShare.value };
  }

  return withCatch;
}

async function finishHomeWithRates({
  context,
  rates,
  report,
  rows,
}: FinalizeHomeInput): Promise<Result.Result<Report, Failure>> {
  const questionsResult = await listOpenQuestions({ contracts: context.loaded.contracts, root: context.project.root });

  if (Result.isFailure(questionsResult)) {
    const failure = buildDocumentFailure({ problem: questionsResult.failure });

    return Result.fail(failure);
  }

  const questionCount = questionsResult.success.length;

  const next = buildHomeNext({
    contracts: context.loaded.contracts.length,
    questions: questionCount,
    unexamined: rows.unexamined,
    violated: rows.violated,
  });

  const summary = buildHomeSummary({ base: report.summary, questions: questionCount, rates });

  return Result.succeed({ ...report, next, pieces: rows.pieces, summary });
}

async function buildHomeReport({ context, report, rows }: AssembleHomeInput): Promise<Result.Result<Report, Failure>> {
  const ratesResult = await computeRates({ loaded: context.loaded, root: context.project.root });

  if (Result.isFailure(ratesResult)) {
    const failure = buildDocumentFailure({ problem: ratesResult.failure });

    return Result.fail(failure);
  }

  return await finishHomeWithRates({ context, rates: ratesResult.success, report, rows });
}

async function fillHomeReport({ context, report }: FillHomeInput): Promise<Result.Result<Report, Failure>> {
  const verdictsResult = await readProjectVerdicts({ context });

  if (Result.isFailure(verdictsResult)) {
    return Result.fail(verdictsResult.failure);
  }

  const rowsResult = await measureHomeRows({ context, verdicts: verdictsResult.success });

  if (Result.isFailure(rowsResult)) {
    return Result.fail(rowsResult.failure);
  }

  return await buildHomeReport({ context, report, rows: rowsResult.success });
}

function collectEarlierNotices({ base }: CollectEarlierInput): readonly string[] {
  if (base.failure === undefined) {
    return [...base.notices];
  }

  return [...base.notices, base.failure.message];
}

/** Runs `tenet` (home screen): starts no job, calls no model, and modifies no file. */
export async function runHomeCommand({ context }: RunHomeInput): Promise<Report> {
  const base = buildContextReport({ command: 'home', context });
  const filled = await fillHomeReport({ context, report: base });
  const toolNotices = await findMissingSandboxNotices();

  if (Result.isSuccess(filled)) {
    return { ...filled.success, notices: [...filled.success.notices, ...toolNotices] };
  }

  const earlierNotices = collectEarlierNotices({ base });

  return { ...base, failure: filled.failure, notices: [...earlierNotices, ...toolNotices] };
}
