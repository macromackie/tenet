/** The decision pipeline: deciding the listed clauses of several contracts on the project as it is. */
import type { Contract, Event } from '../../protocol/index.mts';
import { type Ports, runInOrder, type RunItemInput, type Selected } from '../ports/index.mts';
import { runTraced } from '../trace/index.mts';
import { listClauseEvents } from './list-clause-events.mts';
import { readContractVerdicts } from './read-contract-verdicts.mts';

/** Input of `decideContract`. `ids` are the clause ids to decide. */
type DecideContractInput = { readonly contract: Contract; readonly ids: readonly string[]; readonly ports: Ports };

/**
 * Decides the clauses in the contract's document order, as `readContractVerdicts` says. Returns the keeper's own
 * events, then each clause's events in document order.
 */
async function decideContract({ contract, ids, ports }: DecideContractInput): Promise<readonly Event[]> {
  const clauses = contract.clauses.filter((clause) => ids.includes(clause.id));

  async function runCheck(): ReturnType<typeof readContractVerdicts> {
    return await readContractVerdicts({ contract, ids, ports });
  }

  const decided = await runTraced({
    attributes: { clauses: ids.length, contract: contract.name },
    name: 'check',
    run: runCheck,
  });

  const clauseEvents = listClauseEvents({ clauses, contract, verdicts: decided.value });

  return [...decided.events, ...clauseEvents];
}

/** Input of `decideContracts`. `selected` is in the request's contract order. */
type DecideContractsInput = { readonly ports: Ports; readonly selected: readonly Selected[] };

/**
 * Decides every selected clause and emits one `clause` event for each, with the questions it raised. Different
 * contracts run in parallel up to the ports' limit, and the checks of one contract run one after another. Events come
 * out in the order of the request's contracts, then document order of clauses. Once the job is cancelled no further
 * contract starts.
 */
export async function decideContracts({ ports, selected }: DecideContractsInput): Promise<void> {
  async function runItem({ item }: RunItemInput<Selected>): Promise<readonly Event[]> {
    if (ports.signal.aborted) {
      return [];
    }

    return await decideContract({ contract: item.contract, ids: item.ids, ports });
  }

  await runInOrder({ emit: ports.emit, items: selected, maxParallelItems: ports.maxParallelContracts, runItem });
}
