/** Computing project-wide catch rate and script share from current receipt entries. */
import { Effect, Option, Result } from 'effect';
import {
  type Clause,
  type Contract,
  type ContractProblem,
  isEntryCurrent,
  type ProjectInventory,
  type ReceiptEntry,
} from '../contracts/index.mts';

/** Catch rate and script share metrics (each `Option.none()` when its denominator is 0). */
export type Rates = Readonly<{
  catchRate: Option.Option<number>;
  scriptShare: Option.Option<number>;
}>;

/** Input of `computeRates`. */
type ComputeRatesInput = Readonly<{ loaded: ProjectInventory; root: string }>;

type ShareInput = Readonly<{ part: number; whole: number }>;
type ClauseCounts = Readonly<{ bugs: number; caught: number; clauses: number; scripted: number }>;
type MeasureClauseInput = Readonly<{ clause: Clause; contract: Contract; root: string }>;
type CountExamInput = Readonly<{ entry: ReceiptEntry }>;
type SummarizeOutcomesInput = Readonly<{ outcomes: readonly Result.Result<ClauseCounts, ContractProblem>[] }>;
type ItemsOnlyInput = Readonly<{ items: readonly ClauseCounts[] }>;
type SumFieldInput = Readonly<{ items: readonly ClauseCounts[]; pick: (item: ClauseCounts) => number }>;

const RATES_CONCURRENCY = 8;
const EMPTY_CLAUSE_COUNTS = { bugs: 0, caught: 0, clauses: 1, scripted: 0 } as const;

function computeShare({ part, whole }: ShareInput): Option.Option<number> {
  if (whole === 0) {
    return Option.none();
  }

  return Option.some(part / whole);
}

function countExamBugs({ entry }: CountExamInput): Readonly<{ bugs: number; caught: number }> {
  const results = entry.exam?.results ?? [];
  const bugResults = results.filter((result) => result.expected === 'violated');

  const caughtResults = bugResults.filter(
    (result) => result.got.length > 0 && result.got.every((state) => state === 'violated'),
  );

  return { bugs: bugResults.length, caught: caughtResults.length };
}

function buildCurrentClauseCounts({ entry }: CountExamInput): ClauseCounts {
  const examCounts = countExamBugs({ entry });

  if (entry.settled_by === 'script') {
    return { bugs: examCounts.bugs, caught: examCounts.caught, clauses: 1, scripted: 1 };
  }

  return { bugs: examCounts.bugs, caught: examCounts.caught, clauses: 1, scripted: 0 };
}

async function measureClause({
  clause,
  contract,
  root,
}: MeasureClauseInput): Promise<Result.Result<ClauseCounts, ContractProblem>> {
  const entry = contract.receipt?.clauses[clause.id];

  if (entry === undefined) {
    return Result.succeed(EMPTY_CLAUSE_COUNTS);
  }

  const checked = await isEntryCurrent({ clause, directory: contract.dir, entry, root });

  return Result.map(checked, (isCurrent) => {
    if (!isCurrent) {
      return EMPTY_CLAUSE_COUNTS;
    }

    return buildCurrentClauseCounts({ entry });
  });
}

function sumCounts({ items, pick }: SumFieldInput): number {
  let total = 0;

  for (const item of items) {
    total += pick(item);
  }

  return total;
}

function readBugs(item: ClauseCounts): number {
  return item.bugs;
}

function readCaught(item: ClauseCounts): number {
  return item.caught;
}

function readClauses(item: ClauseCounts): number {
  return item.clauses;
}

function readScripted(item: ClauseCounts): number {
  return item.scripted;
}

function computeTotalsRates({ items }: ItemsOnlyInput): Rates {
  const bugs = sumCounts({ items, pick: readBugs });
  const caught = sumCounts({ items, pick: readCaught });
  const clauses = sumCounts({ items, pick: readClauses });
  const scripted = sumCounts({ items, pick: readScripted });
  const catchRate = computeShare({ part: caught, whole: bugs });
  const scriptShare = computeShare({ part: scripted, whole: clauses });

  return { catchRate, scriptShare };
}

function summarizeOutcomes({ outcomes }: SummarizeOutcomesInput): Result.Result<Rates, ContractProblem> {
  const collected: ClauseCounts[] = [];

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    collected.push(outcome.success);
  }

  const rates = computeTotalsRates({ items: collected });

  return Result.succeed(rates);
}

/**
 * Computes catch rate (share of current exam bug cases where every run answered `violated`) and script share (share
 * of clauses with a current receipt entry settled by `script`).
 */
export async function computeRates({ loaded, root }: ComputeRatesInput): Promise<Result.Result<Rates, ContractProblem>> {
  const pairs = loaded.contracts.flatMap((contract) => contract.clauses.map((clause) => ({ clause, contract })));

  const work = Effect.forEach(
    pairs,
    ({ clause, contract }) => Effect.promise(async () => await measureClause({ clause, contract, root })),
    { concurrency: RATES_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);

  return summarizeOutcomes({ outcomes });
}
