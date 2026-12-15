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

function* candidates(files: readonly string[], prefix: string) {
  let lo = 0;
  let hi = files.length;
  while (lo < hi) {
    const mid = Math.floor((lo + hi) / 2);
    if ((files[mid] ?? "") < prefix) lo = mid + 1;
    else hi = mid;
  }
  for (let index = lo; index < files.length; index++) {
    const path = files[index];
    if (path === undefined || !path.startsWith(prefix)) break;
    yield path;
  }
}

function counts(contract: Scope, files: readonly string[]): ScopeHealth {
  const { patterns } = compileScope(contract);
  const included = new Set<string>();
  const excluded = new Set<string>();
  const results = new Map<string, number>();
  for (const kind of ["include", "exclude"]) {
    const union = kind === "include" ? included : excluded;
    for (const pattern of patterns) {
      if (pattern.kind !== kind) continue;
      let count = 0;
      for (const path of candidates(files, pattern.prefix)) {
        if (kind === "exclude" && !included.has(path)) continue;
        if (!pattern.matches(path)) continue;
        union.add(path);
        count++;
      }
      results.set(pattern.glob, count);
    }
  }
  return Object.freeze({
    contract: contract.id,
    path: contract.path,
    matched: included.size - excluded.size,
    patterns: Object.freeze(
      patterns.map(({ glob, kind }) =>
        Object.freeze({ glob, kind, matches: results.get(glob) ?? 0 }),
      ),
    ),
  });
}

const snapshots = new WeakMap<readonly string[], Map<string, ScopeHealth>>();

export function scopeHealth(contracts: readonly Scope[], trackedFiles: Iterable<string>) {
  const cache =
    Array.isArray(trackedFiles) && Object.isFrozen(trackedFiles)
      ? snapshots.getOrInsertComputed(trackedFiles, () => new Map<string, ScopeHealth>())
      : new Map<string, ScopeHealth>();
  let files: string[] | undefined;
  return contracts.map((contract) => {
    const { id, path, root, governs } = contract;
    const key = JSON.stringify([id, path, root, governs]);
    return cache.getOrInsertComputed(key, () => {
      files ??= [...new Set(trackedFiles)].sort();
      return counts(contract, files);
    });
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
