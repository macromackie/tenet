import type { Snapshot } from "../snapshot/index.ts";
import { Schema } from "effect";
import { compileScope } from "./scope.ts";
import type { Contract } from "./policy.ts";
import { Text } from "./validate.ts";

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

function evaluate({ contract, files }: { contract: Scope; files: readonly string[] }) {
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
  for (const path of excluded) included.delete(path);
  const health: ScopeHealth = Object.freeze({
    contract: contract.id,
    path: contract.path,
    matched: included.size,
    patterns: Object.freeze(
      patterns.map(({ glob, kind }) =>
        Object.freeze({ glob, kind, matches: results.get(glob) ?? 0 }),
      ),
    ),
  });
  return { health, members: included };
}

type Matches = { readonly health: ScopeHealth; readonly members: ReadonlySet<string> };
export type Membership = Matches & { readonly doc: Contract };
const universes = new WeakMap<Snapshot, readonly string[]>();
const snapshots = new WeakMap<readonly string[], Map<string, Matches>>();

export function pathsOf(snapshot: Snapshot) {
  return universes.getOrInsertComputed(snapshot, () => Object.freeze(snapshot.glob("**/*")));
}

export function memberships({
  contracts,
  paths,
}: {
  contracts: readonly Contract[];
  paths: readonly string[];
}): readonly Membership[] {
  const cache = Object.isFrozen(paths)
    ? snapshots.getOrInsertComputed(paths, () => new Map<string, Matches>())
    : new Map<string, Matches>();
  let files: string[] | undefined;
  return contracts.map((contract) => {
    const { id, path, root, governs } = contract;
    const key = JSON.stringify([id, path, root, governs]);
    const matches = cache.getOrInsertComputed(key, () => {
      files ??= [...new Set(paths)].sort();
      return evaluate({ contract, files });
    });
    return { doc: contract, ...matches };
  });
}
