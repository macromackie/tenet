/** The decision pipeline: deciding the listed clauses of several contracts on the project as it is. */
import type { Event } from '../../protocol/index.mts';
import { type Ports, runInOrder, type Selected, type RunItemInput } from '../ports/index.mts';
import { decideContract } from './decide-contract.mts';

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
