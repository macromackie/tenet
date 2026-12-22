import { Effect, Schema } from "effect";
import { Digest } from "../../snapshot/index.ts";
import { comparisons, descendants, removedPacks, type Comparison } from "./policy-changes.ts";
import { contractsError } from "../policy/errors.ts";

import type { Policy } from "../policy/policy-schema.ts";
import type { Project } from "../policy/project-view.ts";
import { Decision, DecisionTarget } from "../policy/decisions.ts";
import { destination, roleAuthority } from "../policy/decision-validation.ts";
import { production } from "../policy/ceiling-inventory.ts";
import { coverage } from "./lost-coverage.ts";
import { compare, encode, Text, ClauseId } from "../policy/policy-values.ts";

export const PolicyChange = Schema.Struct({
  clause: Text,
  kind: Schema.Literals(["deleted", "narrowed", "modified", "replaced", "split", "moved"]),
  baseOwner: Text,
  affectedOwners: Schema.Array(Text),
  successors: Schema.Array(DecisionTarget).check(Schema.isUnique()),
  missingProjections: Schema.Array(ClauseId),
  obsoleteChecks: Schema.Array(ClauseId),
  lostSubjects: Schema.Array(Text),
  baseRequirement: Digest,
  headRequirement: Schema.NullOr(Digest),
  decision: Schema.NullOr(Decision),
});
export type PolicyChange = typeof PolicyChange.Type;

const Authority = Schema.Struct({
  candidates: Schema.Array(Text),
  changes: Schema.Array(PolicyChange),
});

type Authority = typeof Authority.Type;
export type AuthorityPlan = ComparisonIndex & Authority;

type ComparisonIndex = Effect.Success<ReturnType<typeof comparisons>>;
type Context = ComparisonIndex & {
  losses: Effect.Success<ReturnType<typeof coverage>>["lostSubjects"];
  impacts: (id: string) => Impact;
};

type Impact = Pick<PolicyChange, "affectedOwners" | "missingProjections" | "obsoleteChecks">;

function changeKind(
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

function missingLinks(ctx: ComparisonIndex, match: Comparison, missing: Set<string>) {
  for (const parent of match.base.clause.parents) {
    const parents = ctx.matches.get(parent)?.successors ?? [];
    if (!match.successors.length) missing.add(match.base.clause.id);
    for (const { clause } of match.successors) {
      if (!parents.length) missing.add(clause.id);
      for (const p of parents) {
        if (clause.parents.includes(p.clause.id)) continue;
        missing.add(parents.length > 1 ? p.clause.id : clause.id);
      }
    }
  }
}

function missingChecks({ base, successors }: Comparison, checks: Set<string>) {
  const { command, implementation } = base.clause;
  if (!command) return;
  if (!successors.length) checks.add(base.clause.id);
  for (const { clause } of successors) {
    if (
      clause.implementation !== implementation ||
      JSON.stringify(clause.command) !== JSON.stringify(command)
    )
      checks.add(clause.id);
  }
}

function localImpact(ctx: ComparisonIndex, id: string) {
  const owners = new Set<string>();
  const missing = new Set<string>();
  const checks = new Set<string>();
  const current = ctx.head.entries.get(id);
  if (current) owners.add(current.contract.owner);
  const match = ctx.matches.get(id);
  if (match) {
    owners.add(match.base.contract.owner);
    missingLinks(ctx, match, missing);
    missingChecks(match, checks);
  }
  return { owners, missing, checks };
}

type LocalImpact = ReturnType<typeof localImpact>;

function inherit(parent: LocalImpact, child: LocalImpact) {
  const size = parent.owners.size + parent.missing.size + parent.checks.size;
  for (const owner of child.owners) parent.owners.add(owner);
  for (const id of child.missing) parent.missing.add(id);
  for (const id of child.checks) parent.checks.add(id);
  return size !== parent.owners.size + parent.missing.size + parent.checks.size;
}

function impactIndex(ctx: ComparisonIndex, roots: Iterable<string>) {
  const selected = descendants(roots, ctx.children);
  const impacts = new Map<string, LocalImpact>();
  const entry = (id: string) => impacts.getOrInsertComputed(id, () => localImpact(ctx, id));
  const parents = new Map<LocalImpact, Set<LocalImpact>>();
  for (const id of selected) {
    for (const child of ctx.children.get(id) ?? []) {
      parents.getOrInsertComputed(entry(child), () => new Set()).add(entry(id));
    }
  }

  // Replacement links run both ways. Propagate only newly discovered impacts.
  const pending = new Set(impacts.values());
  for (const child of pending) {
    pending.delete(child);
    for (const parent of parents.get(child) ?? []) {
      if (inherit(parent, child)) pending.add(parent);
    }
  }
  return (id: string): Impact => {
    const { owners, missing, checks } = entry(id);
    return {
      affectedOwners: [...owners].sort(),
      missingProjections: [...missing].sort(),
      obsoleteChecks: [...checks].sort(),
    };
  };
}

function change(ctx: Context, match: Comparison): PolicyChange {
  const { base, decision } = match;
  const clause = base.clause.id;
  const successors = match.successors.map((s) => s.clause.id);
  const revisions = match.successors.map((s) => s.effective);
  const lostSubjects = ctx.losses(match);
  return {
    clause,
    kind: changeKind(match, lostSubjects),
    baseOwner: base.contract.owner,
    ...ctx.impacts(clause),
    successors,
    lostSubjects,
    baseRequirement: base.effective,
    headRequirement: destination(revisions),
    decision,
  };
}

function removals(base: Policy, head: Policy): PolicyChange[] {
  const changes: PolicyChange[] = [];
  for (const { id, rules, digest } of removedPacks(base, head)) {
    changes.push({
      clause: id,
      kind: "deleted",
      baseOwner: id,
      affectedOwners: [id],
      successors: [],
      missingProjections: [],
      obsoleteChecks: rules
        .filter((r) => r.binding !== "semantic")
        .map((r) => r.clause)
        .sort(),
      lostSubjects: [],
      baseRequirement: digest,
      headRequirement: null,
      decision: null,
    });
  }
  return changes;
}

export const authorityPlan = Effect.fn("tenet.contracts.authorityPlan")(function* (
  project: Project,
) {
  const { base, head } = project;
  const changes = removals(base.policy, head.policy);
  const comparison = yield* comparisons(
    base.policy,
    head.policy,
    project.comparisonGaps.length > 0 && !base.policy.contracts.length,
  );
  const { candidates, lostSubjects } = yield* coverage(project);
  const roles = yield* roleChange(project, candidates);
  if (roles) changes.push(roles);
  const changed = new Map<string, Comparison>();
  for (const [id, match] of comparison.matches) {
    const current = comparison.head.entries.get(id);
    if (
      match.successors.length !== 1 ||
      match.base.effective !== current?.effective ||
      match.base.contract.path !== current.contract.path
    )
      changed.set(id, match);
  }
  const ctx: Context = {
    ...comparison,
    impacts: impactIndex(comparison, changed.keys()),
    losses: lostSubjects,
  };
  for (const match of changed.values()) changes.push(change(ctx, match));
  changes.sort((a, b) => compare(a.clause, b.clause));
  const authority = yield* encode(Authority, { changes, candidates });
  return { ...comparison, ...authority } satisfies AuthorityPlan;
}, Effect.mapError(contractsError));

const roleChange = Effect.fnUntraced(function* (project: Project, paths: readonly string[]) {
  const { base, head } = project;
  const { from, to, decision, owners } = roleAuthority(base.policy, head.policy);
  if (from === to || !base.policy.packs.some((pack) => pack.id === "universal@1")) return;
  const after = head.policy.config?.roles ?? {};
  const old = yield* production(head, base.policy, paths);
  const current = yield* production(head, base.policy, paths, after);
  const lostSubjects = [...old.keys()].filter((path) => !current.has(path));
  if (!lostSubjects.length) return;
  const owner = decision?.owner ?? owners[0] ?? "universal@1";
  return {
    clause: "roles",
    kind: "narrowed",
    baseOwner: owner,
    affectedOwners: owners.length ? owners : [owner],
    successors: ["roles"],
    missingProjections: [],
    obsoleteChecks: ["universal@1#file-ceiling", "universal@1#function-ceiling"],
    lostSubjects,
    baseRequirement: from,
    headRequirement: to,
    decision,
  } satisfies PolicyChange;
});
