/** The live exam of one pack contract: examine every clause without a current entry, and write the receipt. */
import { Effect, Option } from 'effect';
import type { Limiter } from '../agent/index.mts';
import type { ReceiptEntry } from '../protocol/index.mts';
import { gradeInUnits } from './grade-in-units.mts';
import { readClauseResult } from './read-clause-result.mts';
import { readShippedResults } from './read-shipped-results.mts';
import type { Budget, ClauseResult, ContractResult, Envs, Options, PackContract } from './types.mts';
import { writeReceipt } from './write-receipt.mts';

/** What bounds each kind of job: script jobs by the cores, reading jobs by how many model calls may wait at once. */
export type Limiters = { readonly reading: Limiter; readonly script: Limiter };

/** Input of `gradeContract`. */
export type GradeContractInput = {
  readonly budget: Budget;
  readonly contract: PackContract;
  readonly envs: Envs;
  readonly keeper: string;
  readonly limiters: Limiters;
  readonly options: Options;
};

/** The script and the reading exams of one contract run side by side. */
const WAY_CONCURRENCY = 2;

type IsTodoInput = { readonly options: Options; readonly result: ClauseResult };

type MergeResultsInput = { readonly graded: readonly ReadonlyMap<string, ReceiptEntry>[]; readonly results: readonly ClauseResult[] };

/** A clause is examined when it has no current entry, or when it failed and failures are retried. */
function isTodo({ options, result }: IsTodoInput): boolean {
  return result.outcome === 'not_examined' || (options.shouldRetryFailed && result.outcome === 'failed');
}

/** Each clause's new entry, or its current shipped one. A shipped entry that is not current is dropped. */
function mergeResults({ graded, results }: MergeResultsInput): readonly ClauseResult[] {
  const pairs = graded.flatMap((found) => [...found]);
  const entries = new Map(pairs);

  return results.map((result) => {
    const found = entries.get(result.clause.id);
    const fresh = Option.fromUndefinedOr(found);

    if (Option.isSome(fresh)) {
      return readClauseResult({ clause: result.clause, entry: fresh, isCurrent: true });
    }

    if (result.outcome === 'not_examined') {
      return { ...result, entry: Option.none() };
    }

    return result;
  });
}

type SplitTodoInput = { readonly options: Options; readonly results: readonly ClauseResult[] };

/** The ids of the clauses to examine, by script and by reading. Readings are left out unless asked for. */
function splitTodo({ options, results }: SplitTodoInput): { readonly readings: readonly string[]; readonly scripts: readonly string[] } {
  const todo = results.filter((result) => isTodo({ options, result })).map((result) => result.clause);
  const scripts = todo.filter((clause) => Option.isSome(clause.check)).map((clause) => clause.id);
  const readings = todo.filter((clause) => Option.isNone(clause.check) && options.includeReading).map((clause) => clause.id);

  return { readings, scripts };
}

/**
 * Examines the clauses whose shipped entry is missing or not current: script clauses by their shipped check with no
 * model, reading clauses by the keeper's reading when readings are asked for. Writes the receipt and returns how
 * every clause came out.
 */
export async function gradeContract(input: GradeContractInput): Promise<ContractResult> {
  const { contract, envs, keeper, limiters, options } = input;
  const shipped = await readShippedResults({ contract });
  const { readings, scripts } = splitTodo({ options, results: shipped });
  const byScript = { contract, ids: scripts, keeper, limiter: limiters.script, way: { env: envs.script, kind: 'script' } } as const;
  const byReading = { contract, ids: readings, keeper, limiter: limiters.reading, way: { budget: input.budget, env: envs.reading, kind: 'reading' } } as const;
  const ways = Effect.forEach([byScript, byReading], (way) => Effect.promise(async () => await gradeInUnits(way)), { concurrency: WAY_CONCURRENCY });
  const graded = await Effect.runPromise(ways);
  const results = mergeResults({ graded, results: shipped });

  await writeReceipt({ contract, results });

  return { contract, results };
}
