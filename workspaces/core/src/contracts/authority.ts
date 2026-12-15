import { Effect, Schema } from "effect";
import { Digest, fingerprint } from "../kernel/index.ts";
import { changeKind, comparisons, type Comparison } from "./changes.ts";
import { contractsError } from "./errors.ts";
import { Obligation, withSide } from "./obligation.ts";
import type { Policy, Project } from "./index.ts";
import { Decision, DecisionTarget, destination, roleAuthority } from "./decisions.ts";
import { production } from "./adoption.ts";
import { coverage } from "./coverage.ts";
import { descendants } from "./projection.ts";
import { compare, encode, Text, ClauseId } from "./validate.ts";

export const AUTHORITY_ESCALATION_REASON =
  "Semantic review required to establish equivalent wording for ";

export function authorityEscalationReason(subject: string) {
  return AUTHORITY_ESCALATION_REASON + subject;
}

export function needsSemanticWordingEscalation(change: PolicyChange, reason: string) {
  return change.successors.length > 0 && reason === authorityEscalationReason(change.clause);
}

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

export const Authority = Schema.Struct({
  candidates: Schema.Array(Text),
  changes: Schema.Array(PolicyChange),
  obligations: Schema.Array(Obligation),
});

export type Authority = typeof Authority.Type;
export type AuthorityPlan = ComparisonIndex & Authority;

type ComparisonIndex = Effect.Success<ReturnType<typeof comparisons>>;
type Context = ComparisonIndex & {
  losses: Effect.Success<ReturnType<typeof coverage>>["lostSubjects"];
  impacts: (id: string) => Impact;
};

type Impact = Pick<PolicyChange, "affectedOwners" | "missingProjections" | "obsoleteChecks">;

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

function adopted(policy: Policy) {
  return new Set([...(policy.config?.pack.use ?? []), ...policy.packs.map((pack) => pack.id)]);
}

function removals(base: Policy, head: Policy): PolicyChange[] {
  const changes: PolicyChange[] = [];
  const active = adopted(head);
  for (const id of adopted(base)) {
    if (active.has(id)) continue;
    const pack = base.packs.find((p) => p.id === id);
    changes.push({
      clause: id,
      kind: "deleted",
      baseOwner: id,
      affectedOwners: [id],
      successors: [],
      missingProjections: [],
      obsoleteChecks: pack?.rules.map((r) => r.clause).sort() ?? [],
      lostSubjects: [],
      baseRequirement: pack?.digest ?? fingerprint(id),
      headRequirement: null,
      decision: null,
    });
  }
  return changes;
}

export function authorityObligation(
  change: PolicyChange,
  target: string,
  project: Project,
): Obligation {
  const clause = "universal@1#policy-authority";
  const identity: Pick<Obligation, "cell" | "clause" | "subject" | "scope"> = {
    cell: "head/head",
    clause,
    subject: change.clause,
    scope: change.clause === "roles" ? "roles" : "policy",
  };
  const base = project.base.policy.digest;
  const head = project.head.policy.digest;
  return {
    ...identity,
    target,
    id: fingerprint(identity),
    binding: { kind: "embedded", rule: clause },
    requirement: fingerprint({ base, head, change }),
  };
}

export const authorityPlan = Effect.fn("tenet.contracts.authorityPlan")(function* (
  project: Project,
) {
  const { base, head } = project;
  const changes = removals(base.policy, head.policy);
  const comparison = yield* comparisons(base.policy, head.policy);
  const { candidates, lostSubjects } = yield* coverage(project);
  const roles = yield* roleChange(project, candidates);
  if (roles) changes.push(roles);
  const changed = new Map<string, Comparison>();
  for (const [id, match] of comparison.matches) {
    const current = comparison.head.entries.get(id);
    if (
      match.successors.length !== 1 ||
      match.base.revision !== current?.revision ||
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
  const obligations = changes.map((item) => {
    const target = ctx.base.entries.get(item.clause)?.contract.path ?? "tenet.toml";
    return authorityObligation(item, target, project);
  });
  const authority = yield* encode(Authority, { changes, obligations, candidates });
  return {
    ...comparison,
    ...authority,
    obligations: authority.obligations.map(withSide),
  } satisfies AuthorityPlan;
}, Effect.mapError(contractsError));

const roleChange = Effect.fnUntraced(function* (project: Project, paths: readonly string[]) {
  const { base, head } = project;
  const { from, to, decision, owners } = roleAuthority(base.policy, head.policy);
  if (from === to || !adopted(base.policy).has("universal@1")) return;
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
