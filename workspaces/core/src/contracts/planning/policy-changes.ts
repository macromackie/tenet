import { Effect } from "effect";
import type { Contract, Policy } from "../policy/policy-schema.ts";
import type { Decision } from "../policy/decisions.ts";
import { matchDecisions } from "../policy/decision-validation.ts";
import { projectionError } from "../policy/projection.ts";
import { indexPolicy, type PolicyIndex, type Requirement } from "../policy/requirements.ts";

export type Comparison = {
  base: Requirement;
  successors: readonly Requirement[];
  decision: Decision | null;
};

export function removedPacks(base: Policy, head: Policy) {
  const retained = new Set(head.packs.map((pack) => pack.id));
  return base.packs.filter((pack) => !retained.has(pack.id));
}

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
    const successors: Requirement[] = [];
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

type Children = ReadonlyMap<string, ReadonlySet<string>>;

function reverse(
  contracts: readonly Contract[],
  matches: ReadonlyMap<string, Comparison>,
): Children {
  const children = new Map<string, Set<string>>();
  function link(from: string, to: string) {
    const ids = children.get(from) ?? new Set<string>();
    ids.add(to);
    children.set(from, ids);
  }

  for (const contract of contracts) {
    for (const { id, parents } of contract.clauses) {
      for (const parent of parents) link(parent, id);
    }
  }
  // A path on either side of a replacement selects the other side's descendants too.
  for (const [id, { successors }] of matches) {
    for (const { clause } of successors) {
      if (id === clause.id) continue;
      link(id, clause.id);
      link(clause.id, id);
    }
  }
  return children;
}

export function descendants(roots: Iterable<string>, children: Children) {
  const ids = new Set(roots);
  for (const id of ids) {
    for (const child of children.get(id) ?? []) ids.add(child);
  }
  return ids;
}
