/** Appoints one keeper per contract of the request. */
import type { AgentFailure, Answer, Keeper } from '../protocol/index.mts';
import { ContractKeeper } from './contract-keeper.mts';
import type { CreateKeepersInput } from './types.mts';

type QueryKeeperInput = { readonly contract: string; readonly question: string };

/** Returns one keeper per contract name. A keeper's brief holds only its own contract. */
export function createKeepers(input: CreateKeepersInput): ReadonlyMap<string, Keeper> {
  const keepers = new Map<string, Keeper>();

  async function queryKeeper({ contract, question }: QueryKeeperInput): Promise<Answer | AgentFailure> {
    const keeper = keepers.get(contract);

    if (keeper === undefined) {
      return { kind: 'no_submission', message: 'no keeper has that name' };
    }

    return await keeper.answer({ from: 'keeper', question });
  }

  for (const contract of input.contracts) {
    const keeper = new ContractKeeper({ contract, input, queryKeeper });

    keepers.set(contract.name, keeper);
  }

  return keepers;
}
