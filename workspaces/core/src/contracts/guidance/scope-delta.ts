import { Effect, Schema } from "effect";
import { packageOwner, type PackageNode } from "../../graph/index.ts";
import { diff, Path, type Change } from "../../snapshot/index.ts";
import { contractsError } from "../policy/errors.ts";
import type { View } from "../policy/project-view.ts";
import { memberships, pathsOf } from "../policy/scope-membership.ts";
import { compare, Text } from "../policy/policy-values.ts";

const ScopeDelta = Schema.Struct({
  contract: Text,
  before: Schema.Natural,
  after: Schema.Natural,
  widened: Schema.Natural,
  narrowed: Schema.Natural,
  addedFiles: Schema.Natural,
  removedFiles: Schema.Natural,
  examples: Schema.Array(Path),
  crossedWorkspaces: Schema.Array(Text),
});
type ScopeDelta = typeof ScopeDelta.Type;

export const ScopePreview = Schema.Struct({
  base: Schema.NullOr(Text),
  changes: Schema.Array(ScopeDelta),
  gaps: Schema.Array(Text),
});
export type ScopePreview = typeof ScopePreview.Type;

function index({ view, paths }: { view: View; paths: readonly string[] }) {
  const scopes = memberships({ contracts: view.policy.contracts, paths });
  return new Map(scopes.map(({ health, members }) => [health.contract, members]));
}

function moves(changes: readonly Change[]) {
  const arrivals = new Map<string, string | null>();
  const departures = new Map<string, string | null>();
  for (const { kind, before, after } of changes) {
    if (kind === "edit") continue;
    if (before?.lane === "ordinary") departures.set(before.path, after ? after.path : null);
    if (after?.lane === "ordinary") arrivals.set(after.path, before ? before.path : null);
  }
  return { arrivals, departures };
}

type Paths = ReadonlySet<string>;

// A move within scope retains the same obligation even when both path names changed.
function transfers({
  paths,
  others,
  moves,
}: {
  paths: Paths;
  others: Paths;
  moves: Map<string, string | null>;
}) {
  let count = 0;
  for (const [path, other] of moves) {
    if (paths.has(path) && (!other || !others.has(other))) count++;
  }
  return count;
}

function workspaces(packages: readonly PackageNode[]) {
  const byPath = new Map<string, string | null>();
  return (paths: Iterable<string>) => {
    const roots = new Set<string>();
    for (const path of paths) {
      const root = byPath.getOrInsertComputed(
        path,
        () => packageOwner(packages, path)?.root ?? null,
      );
      if (root) roots.add(root);
    }
    return roots;
  };
}

type Comparison = {
  previous: ReturnType<typeof index>;
  baseline: ReturnType<typeof index>;
  proposed: ReturnType<typeof index>;
  files: ReturnType<typeof moves>;
  roots: ReturnType<typeof workspaces>;
};

function compareScope({
  contract,
  comparison,
}: {
  contract: string;
  comparison: Comparison;
}): ScopeDelta | null {
  const { previous, baseline, proposed, files, roots } = comparison;
  const before = previous.get(contract) ?? new Set<string>();
  const after = proposed.get(contract) ?? new Set<string>();
  const prior = baseline.get(contract) ?? new Set<string>();
  const addedFiles = transfers({ paths: after, others: before, moves: files.arrivals });
  const removedFiles = transfers({ paths: before, others: after, moves: files.departures });

  // Compare both policies on current paths. File arrivals are already accounted for above.
  const included = [...after].filter((p) => !files.arrivals.has(p) && !prior.has(p)).sort();
  const narrowed = [...prior].filter((p) => !files.arrivals.has(p) && !after.has(p)).length;
  if (!included.length && !narrowed && !addedFiles && !removedFiles) return null;
  const existing = roots(prior);
  const crossedWorkspaces = [...roots(included)].filter((root) => !existing.has(root)).sort();
  return {
    contract,
    before: before.size,
    after: after.size,
    widened: included.length,
    narrowed,
    addedFiles,
    removedFiles,
    examples: included.slice(0, 5),
    crossedWorkspaces,
  };
}

function fileChanges({ base, head }: { base: View; head: View }) {
  const revision = head.revision;
  if (revision && revision.base === base.snapshot && revision.head === head.snapshot)
    return revision.changes;
  return diff(base.snapshot.manifest, head.snapshot.manifest);
}

function largest(a: ScopeDelta, b: ScopeDelta) {
  return b.widened + b.narrowed - a.widened - a.narrowed || compare(a.contract, b.contract);
}

export const scopeDelta = Effect.fn("tenet.contracts.scopeDelta")(function* (
  base: View | null,
  head: View,
) {
  const gaps = [...(head.comparisonGaps ?? [])];
  const sha = head.revision?.baseSha ?? base?.snapshot.id ?? null;
  const changes: ScopeDelta[] = [];
  if (!base) {
    if (!gaps.length) gaps.push("Missing base policy for scope comparison");
    return { base: sha, changes, gaps };
  }
  const paths = pathsOf(head.snapshot);
  const packages = yield* head.graph.packages(".");
  gaps.push(...packages.gaps);
  const comparison = {
    previous: index({ view: base, paths: pathsOf(base.snapshot) }),
    baseline: index({ view: base, paths }),
    proposed: index({ view: head, paths }),
    files: moves(fileChanges({ base, head })),
    roots: workspaces(packages.value),
  };
  const contracts = new Set([...comparison.previous.keys(), ...comparison.proposed.keys()]);
  for (const id of contracts) {
    const change = compareScope({ contract: id, comparison });
    if (change) changes.push(change);
  }
  return { base: sha, changes: changes.sort(largest), gaps } satisfies ScopePreview;
}, Effect.mapError(contractsError));
