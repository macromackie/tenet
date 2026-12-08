/** The clauses a `check` or `examine` job names, matched to the contracts of its request. */
import { Option, Result } from 'effect';
import type { ClauseSelection, Contract, JobError } from '../../protocol/index.mts';

/** One contract and the ids of its clauses to work on. */
export type Selected = { readonly contract: Contract; readonly ids: readonly string[] };

/** Input of `readSelection`. */
type ReadSelectionInput = { readonly contracts: readonly Contract[]; readonly selection: ClauseSelection };

/** Input of `hasUnknownClause`. */
type HasUnknownClauseInput = { readonly selected: Selected };

/** Tells whether the selection names a clause its contract does not hold. */
function hasUnknownClause({ selected }: HasUnknownClauseInput): boolean {
  const { contract, ids } = selected;

  return ids.some((id) => !contract.clauses.some((clause) => clause.id === id));
}

/** Input of `readUnknown`. */
type ReadUnknownInput = ReadSelectionInput & { readonly selected: readonly Selected[] };

/** The `bad_request` of a selection that names a contract or a clause the request does not hold, if any. */
function readUnknown({ contracts, selected, selection }: ReadUnknownInput): Option.Option<JobError> {
  const unknownContract = Object.keys(selection).find((name) => !contracts.some((contract) => contract.name === name));

  if (unknownContract !== undefined) {
    const message = `the payload names an unknown contract ${JSON.stringify(unknownContract)}`;

    return Option.some({ code: 'bad_request', message });
  }

  const unknownClause = selected.find((one) => hasUnknownClause({ selected: one }));

  if (unknownClause !== undefined) {
    const message = `the payload names an unknown clause of ${JSON.stringify(unknownClause.contract.name)}`;

    return Option.some({ code: 'bad_request', message });
  }

  return Option.none();
}

/**
 * Matches the selection to the request's contracts, in the request's order. A contract or a clause the request does
 * not hold is a `bad_request`, because the CLI selects only from what it sent.
 */
export function readSelection({ contracts, selection }: ReadSelectionInput): Result.Result<readonly Selected[], JobError> {
  const listed = contracts.map((contract): Selected => ({ contract, ids: selection[contract.name] ?? [] }));
  const selected = listed.filter(({ ids }) => ids.length > 0);
  const unknown = readUnknown({ contracts, selected, selection });

  if (Option.isSome(unknown)) {
    return Result.fail(unknown.value);
  }

  return Result.succeed(selected);
}
