/** Listing selected clauses that have a current passed receipt entry and no cached verdict. */
import { Effect, Option, Result } from 'effect';
import type { Contract } from '../../contracts/index.mts';
import type { Failure } from '../../report/index.mts';
import type { ProjectContext } from '../context/index.mts';
import type { Selection } from '../selection/index.mts';
import { findVerdict, type Verdicts } from '../verdicts/index.mts';
import { readContractStandings } from './read-contract-standings.mts';

const PENDING_CONCURRENCY = 4;

/** Input of `listPendingClauses`. */
type ListPendingInput = Readonly<{
  context: ProjectContext;
  selection: Selection;
  verdicts: Verdicts;
}>;

type ListContractPendingInput = Readonly<{
  context: ProjectContext;
  contract: Contract;
  verdicts: Verdicts;
}>;

type ContractPending = Readonly<{ contract: string; ids: readonly string[] }>;

async function listContractPending({
  context,
  contract,
  verdicts,
}: ListContractPendingInput): Promise<Result.Result<ContractPending, Failure>> {
  const standingsResult = await readContractStandings({ context, contract });

  if (Result.isFailure(standingsResult)) {
    return Result.fail(standingsResult.failure);
  }

  const ids = standingsResult.success.flatMap(({ clause, standing }) => {
    if (standing.kind !== 'ready') {
      return [];
    }

    const cached = findVerdict({ clause: clause.id, contract: contract.name, key: standing.key, verdicts });

    if (Option.isSome(cached)) {
      return [];
    }

    return [clause.id];
  });

  return Result.succeed({ contract: contract.name, ids });
}

/** Lists selected clauses that have a current passed receipt entry and no cached verdict. */
export async function listPendingClauses({
  context,
  selection,
  verdicts,
}: ListPendingInput): Promise<Result.Result<ReadonlyMap<string, readonly string[]>, Failure>> {
  const selected = context.loaded.contracts.filter((contract) => selection.names.has(contract.name));

  const work = Effect.forEach(
    selected,
    (contract) => Effect.promise(async () => await listContractPending({ context, contract, verdicts })),
    { concurrency: PENDING_CONCURRENCY },
  );

  const outcomes = await Effect.runPromise(work);
  const pendingClauses = new Map<string, readonly string[]>();

  for (const outcome of outcomes) {
    if (Result.isFailure(outcome)) {
      return Result.fail(outcome.failure);
    }

    if (outcome.success.ids.length > 0) {
      pendingClauses.set(outcome.success.contract, outcome.success.ids);
    }
  }

  return Result.succeed(pendingClauses);
}
