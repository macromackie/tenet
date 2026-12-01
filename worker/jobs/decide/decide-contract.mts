/** Deciding the listed clauses of one contract on the project as it is. */
import type { Contract, Event } from '../../protocol/index.mts';
import type { Ports } from '../ports/index.mts';
import { listClauseEvents } from './list-clause-events.mts';
import { readContractVerdicts } from './read-contract-verdicts.mts';

/** Input of `decideContract`. `ids` are the clause ids to decide. */
type DecideContractInput = { readonly contract: Contract; readonly ids: readonly string[]; readonly ports: Ports };

/**
 * Decides the clauses in the contract's document order, as `readContractVerdicts` says. Returns the keeper's own
 * events, then each clause's events in document order.
 */
export async function decideContract({ contract, ids, ports }: DecideContractInput): Promise<readonly Event[]> {
  const clauses = contract.clauses.filter((clause) => ids.includes(clause.id));
  const decided = await readContractVerdicts({ contract, ids, ports });
  const clauseEvents = listClauseEvents({ clauses, contract, verdicts: decided.value });

  return [...decided.events, ...clauseEvents];
}
