/** Determining each clause's pre-job standing (`ready` with verdict key, or `unverified` with reason). */
import { Effect, Option, Result } from 'effect';
import {
  type Clause,
  type Contract,
  type ContractProblem,
  hashFiles,
  isEntryCurrent,
  type Models,
  type Reason,
  type ReceiptEntry,
} from '../contracts/index.mts';
import { buildVerdictKey } from './verdicts/index.mts';

/** Where a clause stands before any job runs. */
export type Standing =
  | Readonly<{ key: string; kind: 'ready' }>
  | Readonly<{ kind: 'unverified'; reason: Reason }>;

/** A clause paired with its computed pre-job standing. */
export type ClauseStanding = Readonly<{ clause: Clause; standing: Standing }>;

/** Input of `listStandings`. */
type ListStandingsInput = Readonly<{
  contract: Contract;
  models: Models;
  root: string;
}>;

type ReadStandingInput = Readonly<{
  clause: Clause;
  contract: Contract;
  governed: string;
  models: Models;
  root: string;
}>;

type EvaluateEntryInput = Readonly<{
  clause: Clause;
  entry: ReceiptEntry;
  governed: string;
  models: Models;
}>;

type ReadingModelsInput = Readonly<{ entry: ReceiptEntry; models: Models }>;

type CollectStandingsInput = Readonly<{
  outcomes: readonly Result.Result<ClauseStanding, ContractProblem>[];
}>;

const STANDING_CONCURRENCY = 8;

function pickReadingModels({ entry, models }: ReadingModelsInput): Option.Option<Models> {
  if (entry.settled_by === 'reading') {
    return Option.some(models);
  }

  return Option.none();
}

function evaluateCurrentEntry({ clause, entry, governed, models }: EvaluateEntryInput): ClauseStanding {
  if (entry.exam === undefined) {
    return { clause, standing: { kind: 'unverified', reason: 'not_examined' } };
  }

  if (!entry.exam.passed || entry.settled_by === 'none') {
    return { clause, standing: { kind: 'unverified', reason: 'exam_failed' } };
  }

  const reading = pickReadingModels({ entry, models });
  const key = buildVerdictKey({ clause, entry, governed, reading });

  return { clause, standing: { key, kind: 'ready' } };
}

async function readClauseStanding({
  clause,
  contract,
  governed,
  models,
  root,
}: ReadStandingInput): Promise<Result.Result<ClauseStanding, ContractProblem>> {
  const entry = contract.receipt?.clauses[clause.id];

  if (entry === undefined) {
    return Result.succeed({ clause, standing: { kind: 'unverified', reason: 'not_examined' } });
  }

  const current = await isEntryCurrent({ clause, directory: contract.dir, entry, root });

  if (Result.isFailure(current)) {
    return Result.fail(current.failure);
  }

  if (!current.success) {
    return Result.succeed({ clause, standing: { kind: 'unverified', reason: 'receipt_stale' } });
  }

  const evaluated = evaluateCurrentEntry({ clause, entry, governed, models });

  return Result.succeed(evaluated);
}

function collectStandings({ outcomes }: CollectStandingsInput): Result.Result<readonly ClauseStanding[], ContractProblem> {
  const standings: ClauseStanding[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    standings.push(outcome.success);
  }

  return Result.succeed(standings);
}

/**
 * Computes the standing of every clause of `contract` in document order. Clauses without a current passed receipt
 * entry become `unverified` (`not_examined`, `receipt_stale`, or `exam_failed`) and are never sent to a job.
 */
export async function listStandings({
  contract,
  models,
  root,
}: ListStandingsInput): Promise<Result.Result<readonly ClauseStanding[], ContractProblem>> {
  const governed = await hashFiles({ files: contract.governed, root });

  if (Result.isFailure(governed)) {
    return Result.fail(governed.failure);
  }

  const governedHash = governed.success;

  const work = Effect.forEach(
    contract.clauses,
    (clause) =>
      Effect.promise(async () => await readClauseStanding({ clause, contract, governed: governedHash, models, root })),
    { concurrency: STANDING_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return collectStandings({ outcomes });
}
