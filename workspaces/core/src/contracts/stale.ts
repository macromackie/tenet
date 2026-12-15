import { Schema } from "effect";
import { compileScope } from "./scope.ts";
import type { Contract } from "./policy.ts";
import { Text } from "./validate.ts";

export type StaleScope = { id: string; path: string; glob: string };
type Scope = Pick<Contract, "id" | "path" | "root" | "governs">;

export const ScopeHealth = Schema.Struct({
  contract: Text,
  path: Text,
  matched: Schema.Natural,
  patterns: Schema.Array(
    Schema.Struct({
      glob: Text,
      kind: Schema.Literals(["include", "exclude"]),
      matches: Schema.Natural,
    }),
  ),
});
export type ScopeHealth = typeof ScopeHealth.Type;

export function scopeHealth(
  contracts: readonly Scope[],
  trackedFiles: Iterable<string>,
): ScopeHealth[] {
  const files = [...new Set(trackedFiles)];
  return contracts.map((contract) => {
    const { patterns } = compileScope(contract);
    const included = new Set<string>();
    const excluded = new Set<string>();
    const counts = new Map<string, number>();
    for (const kind of ["include", "exclude"]) {
      const paths = kind === "include" ? files : included;
      const union = kind === "include" ? included : excluded;
      for (const pattern of patterns) {
        if (pattern.kind !== kind) continue;
        let count = 0;
        for (const path of paths) {
          if (!pattern.matches(path)) continue;
          union.add(path);
          count++;
        }
        counts.set(pattern.glob, count);
      }
    }
    return {
      contract: contract.id,
      path: contract.path,
      matched: included.size - excluded.size,
      patterns: patterns.map(({ glob, kind }) => ({ glob, kind, matches: counts.get(glob) ?? 0 })),
    };
  });
}

export function findStaleScopes(contracts: readonly Scope[], trackedFiles: Iterable<string>) {
  const stale: StaleScope[] = [];
  for (const { contract: id, path, patterns } of scopeHealth(contracts, trackedFiles)) {
    for (const { glob, matches, kind } of patterns) {
      if (kind === "include" && !matches) stale.push({ id, path, glob });
    }
  }
  return stale;
}
