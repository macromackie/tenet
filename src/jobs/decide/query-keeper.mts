/** One `check` job of a keeper on some clauses of its contract, with its cost. */
import { Result } from 'effect';
import { settle } from '../../cases/index.mts';
import type { CheckRun, Decision, FailedDecision, Reason } from '../../protocol/index.mts';
import type { Reader } from './read-models.mts';
import type { ContractWork } from './types.mts';

/** Input of `queryKeeper`. `failures` are the failing checks the keeper explains, empty for a reading. */
type QueryKeeperInput = {
  readonly clauses: readonly string[];
  readonly failures: readonly CheckRun[];
  readonly reader: Reader;
  readonly work: ContractWork;
};

/** The keeper's decision on each clause it was asked about, and the cost of each clause's share of the job. */
export type KeeperAnswer = {
  readonly costUsd: number;
  readonly decisions: ReadonlyMap<string, Decision>;
  /** Why a clause the keeper gave no usable decision on is unverified: `budget` once it is spent, else `keeper_error`. */
  readonly failure: Reason;
};

/** Input of `readFailure`. */
type ReadFailureInput = { readonly reader: Reader };

/** A keeper that stopped once the budget was spent reports `budget`, and any other stop `keeper_error`. */
function readFailure({ reader }: ReadFailureInput): Reason {
  if (reader.models.budget.isSpent()) {
    return 'budget';
  }

  return 'keeper_error';
}

/**
 * Asks the keeper once about all the clauses. A job that throws or fails gives no decisions, so a failed job is never
 * read as the keeper's answer. The cost is split evenly.
 */
export async function queryKeeper({ clauses, failures, reader, work }: QueryKeeperInput): Promise<KeeperAnswer> {
  const { diff, ports } = work;

  async function runCheck(): Promise<readonly (Decision | FailedDecision)[]> {
    return await reader.keeper.check({ clauses, diff, failures, tree: { root: ports.root } });
  }

  async function settleCheck(): Promise<Result.Result<readonly (Decision | FailedDecision)[], Error>> {
    return await settle({ run: runCheck });
  }

  const measured = await ports.meter.measure({ run: settleCheck });
  const given = Result.getOrElse(measured.value, (): readonly (Decision | FailedDecision)[] => []);
  const asked = given.filter((decision) => !('failure' in decision) && clauses.includes(decision.clause));
  const pairs = asked.map((decision) => [decision.clause, decision] as const);
  const decisions = new Map(pairs);
  const share = measured.costUsd / Math.max(clauses.length, 1);

  return { costUsd: share, decisions, failure: readFailure({ reader }) };
}
