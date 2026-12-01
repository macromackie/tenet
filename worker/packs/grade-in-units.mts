/** Examining clauses of one pack contract in small jobs that run in parallel, each on its own synced copy. */
import { Effect } from 'effect';
import type { Limiter } from '../agent/index.mts';
import type { ReceiptEntry } from '../protocol/index.mts';
import { gradeClauses } from './grade-clauses.mts';
import { syncContract } from './sync-contract.mts';
import type { Budget, PackContract } from './types.mts';

/** How the clauses are examined: by their shipped checks with no model, or by the keeper's reading. */
type Way =
  | { readonly env: Readonly<Record<string, string>>; readonly kind: 'script' }
  | { readonly budget: Budget; readonly env: Readonly<Record<string, string>>; readonly kind: 'reading' };

/** Input of `gradeInUnits`. */
type GradeInUnitsInput = {
  readonly contract: PackContract;
  readonly ids: readonly string[];
  readonly keeper: string;
  readonly limiter: Limiter;
  readonly way: Way;
};

/** Clauses per job: one per reading job, and a few per script job, so one long contract does not hold the run. */
const UNIT_SIZE = { reading: 1, script: 3 } as const satisfies Readonly<Record<Way['kind'], number>>;

/** Every unit may wait on the limiter at once; the limiter bounds what runs. */
const UNIT_CONCURRENCY = 256;

/** Below this share a reading job is not started, because it could not finish one clause. */
const SMALLEST_SHARE_USD = 0.05;

type UnitInput = GradeInUnitsInput & { readonly unit: readonly string[] };

type ReadJobBudgetInput = Pick<GradeInUnitsInput, 'way'>;

type SplitUnitsInput = Pick<GradeInUnitsInput, 'ids' | 'way'>;

type Pairs = readonly (readonly [string, ReceiptEntry])[];

/** What one job may spend: nothing for a script job, an equal share of what is left for a reading job. */
function readJobBudget({ way }: ReadJobBudgetInput): number {
  if (way.kind === 'script') {
    return 0;
  }

  return way.budget.readShare();
}

/**
 * Examines one unit on a fresh synced copy. A reading job that spent its whole budget leaves its failed entries out,
 * because a reading the budget stopped answers `unverified`, which is not the keeper's answer.
 */
async function gradeUnit(input: UnitInput): Promise<Pairs> {
  const budgetUsd = readJobBudget(input);

  if (input.way.kind === 'reading' && budgetUsd < SMALLEST_SHARE_USD) {
    return [];
  }

  const synced = await syncContract({ contract: input.contract });

  try {
    const graded = await gradeClauses({ budgetUsd, contract: input.contract, env: input.way.env, ids: input.unit, keeper: input.keeper, synced });

    if (input.way.kind === 'reading') {
      input.way.budget.recordSpend(graded.costUsd);
    }

    return [...graded.entries].filter(([, entry]) => !graded.isSpent || entry.exam?.passed === true);
  } finally {
    await synced.dispose();
  }
}

/** Splits the clauses into units: one clause per reading job, a few per script job. */
function splitUnits({ ids, way }: SplitUnitsInput): readonly (readonly string[])[] {
  const size = UNIT_SIZE[way.kind];
  const starts = [...ids.keys()].filter((index) => index % size === 0);

  return starts.map((start) => ids.slice(start, start + size));
}

/** Examines the clauses, each unit when the limiter frees a slot, and returns the entry of every clause examined. */
export async function gradeInUnits(input: GradeInUnitsInput): Promise<ReadonlyMap<string, ReceiptEntry>> {
  const units = splitUnits(input);

  async function runUnit(unit: readonly string[]): Promise<Pairs> {
    async function runTask(): Promise<Pairs> {
      return await gradeUnit({ ...input, unit });
    }

    return await input.limiter.run({ runTask });
  }

  const running = Effect.forEach(units, (unit) => Effect.promise(async () => await runUnit(unit)), { concurrency: UNIT_CONCURRENCY });
  const graded = await Effect.runPromise(running);

  const pairs = graded.flat();

  return new Map(pairs);
}
