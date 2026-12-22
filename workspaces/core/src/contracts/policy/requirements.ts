import { posix } from "node:path";
import { Effect } from "effect";
import { fingerprint, type Digest } from "../../snapshot/index.ts";
import { governed } from "./scope.ts";
import type { Clause, Contract, Policy } from "./policy-schema.ts";
import { ordered, projectionError } from "./projection.ts";

export type Requirement = {
  clause: Clause;
  contract: Contract;
  applies: (path: string) => boolean;
  revision: Digest;
  effective: Digest;
};

export type PolicyIndex = Effect.Success<ReturnType<typeof indexPolicy>>;

export function policyPaths(index: PolicyIndex, contract: Contract, clause?: Clause) {
  const paths = new Set([contract.path]);
  const ids = new Set(clause ? [clause.id] : contract.clauses.map((c) => c.id));
  for (const id of ids) {
    const entry = index.entries.get(id);
    if (!entry) continue;
    paths.add(entry.contract.path);
    if (entry.contract.topology)
      paths.add(posix.join(entry.contract.root, entry.contract.topology));
    for (const path of entry.clause.checkFiles ?? []) paths.add(path);
    for (const parent of entry.clause.parents) ids.add(parent);
  }
  return [...paths].sort();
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
  const entries = new Map<string, Requirement>();
  for (const contract of policy.contracts) {
    const metadata = contractMetadataDigest(contract);
    for (const clause of contract.clauses) {
      const { id } = clause;
      const applies = governed({
        root: contract.root,
        governs: contract.governs,
        scope: clause.scope,
      });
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
