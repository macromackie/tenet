import { Effect } from "effect";
import { fingerprint, type Digest } from "../snapshot/index.ts";
import { governed } from "./scope.ts";
import type { Clause, Contract, Policy } from "./policy.ts";
import type { Decision } from "./decisions.ts";
import type { PolicyChange } from "./authority.ts";
import { matchDecisions } from "./decisions.ts";
import { ordered, projectionError, reverse } from "./projection.ts";

type Entry = {
  clause: Clause;
  contract: Contract;
  applies: (path: string) => boolean;
  revision: Digest;
  effective: Digest;
};

export type Comparison = {
  base: Entry;
  successors: readonly Entry[];
  decision: Decision | null;
};

export type PolicyIndex = Effect.Success<ReturnType<typeof indexPolicy>>;

export function removedPacks(base: Policy, head: Policy) {
  const retained = new Set(head.packs.map((pack) => pack.id));
  return base.packs.filter((pack) => !retained.has(pack.id));
}

function contractMetadataDigest({
  id,
  root,
  owner,
  kind,
  governs,
  topology,
  topologyDigest,
  path,
  sourceHash,
}: Contract) {
  const metadata = {
    path,
    sourceHash,
    id,
    root,
    owner,
    kind,
    governs: [...new Set(governs)].sort(),
  };
  return fingerprint(
    topology ? { ...metadata, topology, topologyDigest: topologyDigest ?? null } : metadata,
  );
}

export const indexPolicy = Effect.fn("tenet.contracts.indexPolicy")(function* (policy: Policy) {
  const edges = new Map<string, readonly string[]>();
  const entries = new Map<string, Entry>();
  for (const contract of policy.contracts) {
    const metadata = contractMetadataDigest(contract);
    const applies = governed(contract);
    for (const clause of contract.clauses) {
      const { id } = clause;
      const revision = localRevision(metadata, clause);
      if (entries.has(id)) return yield* projectionError("Duplicate clause " + id);
      edges.set(id, clause.parents);
      entries.set(id, { contract, clause, applies, revision, effective: revision });
    }
  }

  // An edit to inherited intent must expire a decision even if the local text stands.
  for (const id of yield* ordered(edges, "projection")) {
    const entry = entries.get(id);
    if (!entry) return yield* projectionError("Missing clause " + id);
    if (!entry.clause.parents.length) continue;
    const parents: [string, Digest][] = [];
    for (const parent of [...entry.clause.parents].sort()) {
      const inherited = entries.get(parent);
      if (!inherited) return yield* projectionError("Missing clause " + parent);
      parents.push([parent, inherited.effective]);
    }
    entry.effective = fingerprint(["projection/2", entry.revision, parents]);
  }
  return { policy, entries };
});

export const effectiveRequirement = Effect.fn("tenet.contracts.effectiveRequirement")(function* (
  policy: Policy,
  clause: string,
) {
  const entry = (yield* indexPolicy(policy)).entries.get(clause);
  if (!entry) return yield* projectionError("Missing clause " + clause);
  return entry.effective;
});

const lineage = Effect.fnUntraced(function* (
  base: PolicyIndex,
  head: PolicyIndex,
  unavailable: boolean,
) {
  const links = new Map<string, Set<string>>();
  for (const [id, { clause }] of head.entries) {
    const previous = base.entries.get(id)?.clause.replaces ?? [];
    const fresh = clause.replaces?.filter((prior) => !previous.includes(prior)) ?? [];
    for (const prior of fresh) {
      if (!unavailable && !base.entries.has(prior))
        return yield* projectionError(`Unknown replaces target ${prior} in ${id}`);
    }
    for (const prior of [id, ...fresh]) {
      const ids = links.getOrInsertComputed(prior, () => new Set<string>());
      ids.add(id);
    }
  }
  return links;
});

export const comparisons = Effect.fn("tenet.contracts.comparisons")(function* (
  basePolicy: Policy,
  headPolicy: Policy,
  unavailable = false,
) {
  const base = yield* indexPolicy(basePolicy);
  const head = yield* indexPolicy(headPolicy);
  const links = yield* lineage(base, head, unavailable);
  const decisions = matchDecisions({ base, head, links });
  const matches = new Map<string, Comparison>();
  for (const [id, entry] of base.entries) {
    const declared = links.get(id) ?? new Set<string>();
    const decision = decisions.get(id) ?? null;
    const ids = decision?.successor ?? [...declared].sort();
    const successors: Entry[] = [];
    for (const key of ids) {
      const successor = head.entries.get(key);
      if (!successor) return yield* projectionError(`Missing successor ${key}`);
      successors.push(successor);
    }
    matches.set(id, { base: entry, successors, decision });
  }
  const children = reverse([...basePolicy.contracts, ...headPolicy.contracts], matches);
  return { base, head, matches, children };
});

export function changeKind(
  { base, successors }: Comparison,
  lost: readonly string[],
): PolicyChange["kind"] {
  const [next] = successors;
  if (!next) return "deleted";
  if (successors.length > 1) return "split";
  if (next.clause.id !== base.clause.id) return "replaced";
  if (lost.length) return "narrowed";
  if (next.contract.path !== base.contract.path || next.contract.owner !== base.contract.owner)
    return "moved";
  return "modified";
}

function localRevision(metadata: Digest, clause: Clause) {
  const { id, text, command, implementation = null } = clause;
  return fingerprint([
    "requirement/2",
    {
      replaces: [...(clause.replaces ?? [])].sort(),
      checkFiles: [...(clause.checkFiles ?? [])].sort(),
      metadata,
      id,
      text,
      command,
      implementation,
      parents: [...clause.parents].sort(),
    },
  ]);
}
