/** Appoints and synchronizes one live keeper per contract of the request. */
import type { AgentFailure, Answer, Contract, Keeper } from '../protocol/index.mts';
import { ContractKeeper } from './contract-keeper.mts';
import type { CreateKeepersInput } from './types.mts';

type QueryKeeperInput = { readonly contract: string; readonly question: string };
type ListNeighborsInput = { readonly exclude: string };
type SyncKeepersInput = { readonly contracts: readonly Contract[] };

/** Shared configuration for a live keeper registry, independent of which contracts are currently registered. */
type CreateKeeperRegistryInput = Omit<CreateKeepersInput, 'contracts'>;

/** One live keeper map that preserves unaffected keepers when contracts are added or updated. */
type KeeperRegistry = {
  readonly sync: (input: SyncKeepersInput) => ReadonlyMap<string, Keeper>;
};

/**
 * Opens a live registry of keepers sharing one lookup map for `queryKeeper` and neighbor discovery. Calling `sync`
 * preserves unaffected `ContractKeeper` instances (and their `StartQueue` and `CheckClaims`) while updating or adding
 * only the contracts that changed.
 */
export function createKeeperRegistry(input: CreateKeeperRegistryInput): KeeperRegistry {
  const keepers = new Map<string, ContractKeeper>();

  async function queryKeeper({ contract, question }: QueryKeeperInput): Promise<Answer | AgentFailure> {
    const keeper = keepers.get(contract);

    if (keeper === undefined) {
      return { kind: 'no_submission', message: 'no keeper has that name' };
    }

    return await keeper.answer({ from: 'keeper', question });
  }

  function listNeighbors({ exclude }: ListNeighborsInput): readonly string[] {
    return [...keepers.keys()].filter((name) => name !== exclude);
  }

  function upsertKeeper(contract: Contract): void {
    const existing = keepers.get(contract.name);

    if (existing === undefined) {
      const keeper = new ContractKeeper({ contract, input, listNeighbors, queryKeeper });

      keepers.set(contract.name, keeper);

      return;
    }

    if (existing.contract !== contract) {
      existing.updateContract({ contract });
    }
  }

  function sync({ contracts }: SyncKeepersInput): ReadonlyMap<string, Keeper> {
    const names = contracts.map((contract) => contract.name);
    const activeNames = new Set(names);

    for (const name of keepers.keys()) {
      if (!activeNames.has(name)) {
        keepers.delete(name);
      }
    }

    for (const contract of contracts) {
      upsertKeeper(contract);
    }

    return keepers;
  }

  return { sync };
}
