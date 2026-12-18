import { Effect } from "effect";
import { posix } from "node:path";
import type { Project, View } from "./project.ts";
import type { AuthorityPlan, PolicyChange } from "./authority.ts";
import type { Cell, Binding, PlanClaim, Subject } from "./bindings.ts";
import { pathsFor, subject } from "./members.ts";
import { affected, sorted, type Impact } from "./impact.ts";
import type { Contract, Clause } from "./policy.ts";
import { governed } from "./scope.ts";
import type { PolicyIndex } from "./changes.ts";
import { fingerprint } from "../snapshot/index.ts";

export type Predicate = Omit<
  PlanClaim,
  "id" | "subjects" | "disposition" | "reason" | "governed" | "impact"
> & {
  governed: readonly string[];
  impact: readonly string[];
  members: readonly Subject[];
  force: boolean;
  gap: string | null;
  targetKey?: string;
};
export type Context = {
  scopes: Map<string, readonly string[]>;
  project: Project;
  authority: AuthorityPlan;
  impact: Impact;
};

function policyPaths(index: PolicyIndex, contract: Contract, clause?: Clause) {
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
  return sorted(paths);
}

function missing(contract: Contract, paths: readonly string[]) {
  if (!paths.length) return "Empty governed scope: " + contract.id;
  const applies = governed(contract);
  for (const pattern of contract.governs) {
    if (/^!|[*?{[]/u.test(pattern)) continue;
    const path = posix.join(contract.root, pattern);
    if (applies(path) && !paths.includes(path)) return "Missing governed file: " + path;
  }
  return null;
}

function declared(contract: Contract, clause: Clause): Binding | null {
  if (!clause.command || !clause.implementation || !clause.checkFiles) return null;
  return {
    kind: "declared",
    command: [...clause.command],
    cwd: contract.root || ".",
    files: [...clause.checkFiles],
    implementation: clause.implementation,
  };
}

function scopeOf(ctx: Context, view: View, contract: Contract) {
  const key = JSON.stringify([view.snapshot.id, contract.root, contract.governs]);
  const applies = governed(contract);
  const paths = ctx.scopes.getOrInsertComputed(key, () =>
    Object.freeze(view.snapshot.glob("**/*").filter(applies)),
  );
  const lost = ctx.impact.removed.filter(applies);
  const dependencies = lost.length ? sorted([...paths, ...lost]) : paths;
  return { paths, dependencies };
}

const evaluate = Effect.fnUntraced(function* (
  ctx: Context,
  contract: Contract,
  cell: Cell,
  force: boolean,
) {
  const index = cell.startsWith("head/") ? ctx.authority.head : ctx.authority.base;
  const view = cell.endsWith("/head") ? ctx.project.head : ctx.project.base;
  const { paths, dependencies } = scopeOf(ctx, view, contract);
  const members = ctx.impact.empty ? [] : yield* pathsFor(view, index.policy, paths);
  const gap = missing(contract, paths);
  const blocking = cell.endsWith("/head");
  const result: Predicate[] = [];
  const common = { row: contract.id, cell, governed: paths, members, gap, blocking, force };
  const semantic: Binding = { kind: "semantic" };
  const impactFor = (policy: readonly string[]) =>
    ctx.impact.full ? dependencies : affected(ctx.impact, dependencies, policy, force);
  for (const clause of contract.clauses) {
    const policy = policyPaths(index, contract, clause);
    const requirement = index.entries.get(clause.id)?.effective ?? contract.sourceHash;
    const impact = impactFor(policy);
    const base = { ...common, policyPaths: policy, requirement, impact, clause: clause.id };
    result.push({ ...base, quantifier: "behavior", scope: "behavior", binding: semantic });
    const binding = declared(contract, clause);
    if (binding) result.push({ ...base, scope: "declared", quantifier: "set", binding });
  }
  if (contract.shared.length) {
    const policy = policyPaths(index, contract);
    const impact = impactFor(policy);
    const revisions = contract.clauses.map((c) => index.entries.get(c.id)?.effective ?? null);
    const requirement = fingerprint(["shared/2", contract.sourceHash, revisions]);
    result.push({
      ...common,
      impact,
      requirement,
      policyPaths: policy,
      clause: contract.id,
      scope: "shared",
      binding: semantic,
      quantifier: "behavior",
    });
  }
  return result;
});

export const authored = Effect.fnUntraced(function* (ctx: Context, id: string) {
  const { authority } = ctx;
  const before = authority.base.policy.contracts.find((c) => c.id === id);
  const after = authority.head.policy.contracts.find((c) => c.id === id);
  const changed = authority.changes.some(
    (c) => c.clause.startsWith(id + "#") || c.successors.some((s) => s.startsWith(id + "#")),
  );
  const results = after ? yield* evaluate(ctx, after, "head/head", changed || !before) : [];
  if (before && (changed || !after)) {
    results.push(...(yield* evaluate(ctx, before, "base/head", true)));
    results.push(...(yield* evaluate(ctx, before, "base/base", true)));
    if (after) results.push(...(yield* evaluate(ctx, after, "head/base", true)));
  }
  return results;
});

function policies(index: PolicyIndex, side: "base" | "head", roots: readonly string[]) {
  const paths = new Map<string, Contract>();
  const ids = new Set(roots);
  for (const id of ids) {
    const entry = index.entries.get(id);
    if (!entry) continue;
    paths.set(entry.contract.path, entry.contract);
    for (const parent of entry.clause.parents) ids.add(parent);
  }
  return [...paths.values()].map(({ path, sourceHash, source }) => ({
    side,
    path,
    source: sourceHash,
    bytes: Buffer.byteLength(source),
  }));
}
function equivalence(ctx: Context, change: PolicyChange, common: Predicate): Predicate | undefined {
  const [first, ...rest] = change.successors;
  if (!first || change.decision || change.clause === "roles") return;
  const [base, ...parents] = policies(ctx.authority.base, "base", [change.clause]);
  const after = policies(ctx.authority.head, "head", change.successors);
  if (!base || !after.length) return;
  const policiesForProof = [base, ...parents, ...after] as const;
  return {
    ...common,
    scope: "equivalence",
    policyPaths: sorted(policiesForProof.map((p) => p.path)),
    binding: {
      kind: "semantic",
      equivalence: {
        authority: change.baseOwner,
        successors: [first, ...rest],
        policies: policiesForProof,
      },
    },
    quantifier: "behavior",
  };
}

export const authorityRule = "universal@1#policy-authority";
export function authorityClaims(ctx: Context, ids: readonly string[]) {
  const predicates: Predicate[] = [];
  const losses = new Map<string, PolicyChange[]>();
  for (const change of ctx.authority.changes) {
    const row = affectedRow(ctx, change, ids);
    if (!row) continue;
    const member = subject(change.clause, null, change.clause, "policy");
    const common = authorityPredicate(ctx, row, change.clause, [change], [member]);
    predicates.push(common);
    const comparison = equivalence(ctx, change, common);
    if (comparison) predicates.push(comparison);
    for (const path of change.lostSubjects) losses.getOrInsertComputed(path, () => []).push(change);
  }
  for (const [path, changes] of losses) {
    const row = changes[0] && affectedRow(ctx, changes[0], ids);
    if (!row) continue;
    const members = changes.map((c) => subject(c.clause, null, path, "loss"));
    predicates.push({
      ...authorityPredicate(ctx, row, row, changes, members),
      scope: "scope-loss",
      governed: [path],
      impact: [path],
      targetKey: path,
    });
  }
  return predicates;
}

function affectedRow(ctx: Context, change: PolicyChange, ids: readonly string[]) {
  const owner = ctx.authority.base.entries.get(change.clause)?.contract.id;
  if (owner) return owner;
  if (change.clause === "roles" && ids.includes(authorityRule)) return authorityRule;
  return ids.find((id) => id.startsWith(change.clause + "#")) ?? ids[0];
}

function authorityPredicate(
  ctx: Context,
  row: string,
  clause: string,
  changes: PolicyChange[],
  members: Subject[],
): Predicate {
  const policyPaths = new Set(["tenet.toml", ".contracts/decisions.yaml"]);
  for (const change of changes) {
    const before = ctx.authority.base.entries.get(change.clause);
    if (before) policyPaths.add(before.contract.path);
    for (const id of change.successors) {
      const after = ctx.authority.head.entries.get(id);
      if (after) policyPaths.add(after.contract.path);
    }
  }
  const paths = sorted(changes.flatMap((c) => c.lostSubjects));
  return {
    row,
    clause,
    cell: "head/head",
    scope: clause === "roles" ? "roles" : "policy",
    members,
    binding: { kind: "embedded", rule: authorityRule },
    quantifier: "set",
    force: true,
    requirement: fingerprint([
      "authority/2",
      ctx.project.head.policy.packs.find((p) => p.id === "universal@1")?.digest ?? null,
      changes,
    ]),
    impact: paths,
    governed: paths,
    policyPaths: sorted(policyPaths),
    blocking: true,
    gap: ctx.project.comparisonGaps[0] ?? null,
  };
}
