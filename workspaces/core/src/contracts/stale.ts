import { governed } from "./discover.ts";
import type { Contract } from "./policy.ts";

export type StaleScope = { id: string; path: string; glob: string };

type Scope = Pick<Contract, "id" | "path" | "root" | "governs">;

export function findStaleScopes(contracts: readonly Scope[], trackedFiles: Iterable<string>) {
  const files = [...trackedFiles];
  const stale: StaleScope[] = [];
  for (const contract of contracts) {
    for (const glob of contract.governs) {
      if (!files.some(governed({ root: contract.root, governs: [glob] })))
        stale.push({ id: contract.id, path: contract.path, glob });
    }
  }
  return stale;
}
