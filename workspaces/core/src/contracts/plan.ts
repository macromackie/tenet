import { Effect } from "effect";
import { Digest, fingerprint, type Manifest, type Json } from "../snapshot/index.ts";
import type { Binding, PlanClaim, PlanRow, SubjectSet, PathSet, Cell } from "./bindings.ts";
import { ancestors, type PackId } from "./config.ts";
import { type ChecklistPlan, internPaths, isAuthority, seal } from "./checklist.ts";
import { authorityPlan } from "./authority.ts";
import {
  authored,
  authorityRule,
  authorityClaims,
  type Predicate,
  type Context,
} from "./comparison.ts";
import { sorted, impact, affected } from "./impact.ts";
import { select, selection, localRule, intern } from "./members.ts";
import { contractsError, invalid } from "./errors.ts";
import type { Project } from "./project.ts";
import type { Rule, Policy } from "./policy.ts";
import { compare, unique } from "./validate.ts";

type StandardEntry = { rule: Rule; digest: Digest; owner: PackId };
const inventory = Effect.fnUntraced(function* (policy: Policy) {
  const rows = new Map<string, StandardEntry>();
  const ids = new Set(policy.contracts.map((c) => c.id));
  for (const pack of policy.packs) {
    for (const rule of pack.rules) {
      yield* unique(ids, rule.clause, "plan row");
      if (!rule.clause.startsWith(pack.id + "#"))
        return yield* invalid("Rule outside pack: " + rule.clause);
      rows.set(rule.clause, { rule, digest: pack.digest, owner: pack.id });
    }
  }
  return rows;
});

function ruleInputs(ctx: Context, rule: Rule) {
  return localRule(rule) ? { ...ctx.impact, paths: ctx.impact.ordinary } : ctx.impact;
}

function rulePolicy(entry: StandardEntry, policy: Policy) {
  const { rule, digest } = entry;
  const allowance = applicableRatchet(policy, rule);
  const policyPaths = ["tenet.toml"];
  const fullPolicy = ancestors(entry.owner).includes("universal@1");
  if (fullPolicy) policyPaths.push(...policy.contracts.map((c) => c.path));
  if (allowance) policyPaths.push(".contracts/decisions.yaml");
  const roles = policy.config?.roles ?? {};
  let inputs: Json = fullPolicy ? policy.digest : roles;
  if (rule.clause === "typescript@2#filename-grammar")
    inputs = { roles, filenameRoles: policy.config?.policy.filenameRoles ?? [] };
  const requirement = fingerprint(["rule/2", digest, rule, allowance, inputs]);
  return { requirement, policyPaths };
}

function binding(rule: Rule, cell: Cell, ctx: Context): Binding {
  if (rule.binding === "semantic") {
    const removed = cell.endsWith("/head") ? sorted(ctx.impact.removed) : [];
    return { kind: "semantic", standard: { removed } };
  }
  if (rule.tool) return { kind: "native", tool: rule.tool };
  return { kind: "embedded", rule: rule.clause };
}

function quantifier(rule: Rule) {
  if (rule.binding === "semantic") return "behavior";
  return ["repository", "component"].includes(rule.domain) ? "set" : "each";
}

const standard = Effect.fnUntraced(function* (
  ctx: Context,
  entry: StandardEntry,
  cell: Cell,
  force: boolean,
): Effect.fn.Return<Predicate, import("./errors.ts").ReadError> {
  const { rule } = entry;
  const selected = yield* selection(ctx, cell, rule, force);
  const paths = sorted(selected.paths);
  const policy = cell.startsWith("base/") ? ctx.project.base.policy : ctx.project.head.policy;
  const { requirement, policyPaths } = rulePolicy(entry, policy);
  const removed = yield* lostTargets(ctx, cell, rule);
  const impact = affected(
    ruleInputs(ctx, rule),
    [...paths, ...removed],
    policyPaths,
    force,
    rule.tool === "tsc",
  );
  return {
    row: rule.clause,
    clause: rule.clause,
    cell,
    scope: rule.scope,
    requirement,
    binding: binding(rule, cell, ctx),
    quantifier: quantifier(rule),
    policyPaths: sorted(policyPaths),
    governed: paths,
    members: selected.members,
    impact,
    blocking: cell.endsWith("/head"),
    force: force || ctx.impact.full,
    gap: ("gap" in selected ? selected.gap : null) ?? null,
  };
});

const lostTargets = Effect.fnUntraced(function* (ctx: Context, cell: Cell, rule: Rule) {
  if (!cell.endsWith("/head") || !ctx.impact.removed.length) return [];
  if (rule.binding === "semantic") return ctx.impact.removed;
  if (ctx.impact.full) return [];
  const baseline = cell === "head/head" ? "head/base" : "base/base";
  const before = yield* select(ctx.project, baseline, rule);
  const eligible = new Set(before.paths);
  return ctx.impact.removed.filter((p) => eligible.has(p));
});

function policyChanged(ctx: Context, prior?: StandardEntry, current?: StandardEntry) {
  const { base, head } = ctx.project;
  const roleChange = ctx.authority.changes.some((c) => c.clause === "roles");
  if (
    current &&
    ancestors(current.owner).includes("universal@1") &&
    base.policy.digest !== head.policy.digest
  )
    return true;
  return (
    prior?.digest !== current?.digest ||
    roleChange ||
    ratchetId(base.policy) !== ratchetId(head.policy)
  );
}

const standards = Effect.fnUntraced(function* (
  ctx: Context,
  prior?: StandardEntry,
  current?: StandardEntry,
) {
  const changed = policyChanged(ctx, prior, current);
  const results = current ? [yield* standard(ctx, current, "head/head", changed)] : [];
  if (prior && changed) {
    results.push(yield* standard(ctx, prior, "base/head", true));
    results.push(yield* standard(ctx, prior, "base/base", true));
  }
  const adopting = current && ancestors(current.owner).length && ctx.project.revision.baseSha;
  if (current && changed && (prior || adopting))
    results.push(yield* standard(ctx, current, "head/base", true));
  return results;
});

const settle = Effect.fnUntraced(function* (
  subjectsFor: ReturnType<typeof intern>,
  pathId: ReturnType<typeof internPaths>,
  item: Predicate,
): Effect.fn.Return<PlanClaim, import("./errors.ts").ContractsError> {
  const { members, gap, force, targetKey = "", governed, impact, ...rest } = item;
  const claim = {
    ...rest,
    governed: pathId(governed),
    impact: pathId(impact),
  };
  const subjects = yield* subjectsFor(members);
  const id = fingerprint(["claim/2", claim.row, claim.clause, claim.cell, claim.scope, targetKey]);
  const problem = gap ?? members.find((m) => m.gap)?.gap;
  if (problem) return { ...claim, id, subjects, disposition: "gap", reason: problem };
  const empty = !members.length && claim.quantifier === "each";
  if (empty || (!force && !impact.length))
    return {
      ...claim,
      id,
      subjects,
      disposition: "unaffected",
      reason: empty ? "No eligible subjects" : "Outside the change and its dependencies",
    };
  return { ...claim, id, subjects, disposition: "review", reason: null };
});

function linkApprovals(rows: PlanRow[], claims: PlanClaim[]) {
  const references = claims.filter(isAuthority).map((c) => c.id);
  return rows.map((row) => {
    if (row.id !== authorityRule || row.removed) return row;
    return { ...row, claims: sortedDigests([...row.claims, ...references]) };
  });
}
function sortedDigests(ids: readonly Digest[]) {
  return [...new Set(ids)].sort();
}
function repositoryApproval(item: Predicate) {
  return item.row === authorityRule && item.clause === authorityRule && item.cell === "head/head";
}

const assemble = Effect.fnUntraced(function* (ctx: Context) {
  const { base, head } = ctx.project;
  const prior = yield* inventory(base.policy),
    current = yield* inventory(head.policy);
  const contracts = [...head.policy.contracts, ...base.policy.contracts];
  const ids = sorted([...contracts.map((c) => c.id), ...prior.keys(), ...current.keys()]);
  const authority = authorityClaims(ctx, ids);
  const sets = new Map<Digest, SubjectSet>();
  const subjectsFor = intern(sets);
  const paths = new Map<Digest, PathSet>();
  const pathId = internPaths(paths);
  const claims: PlanClaim[] = [],
    rows: PlanRow[] = [];
  const seen = new Set<string>();
  for (const id of ids) {
    const contract = contracts.find((c) => c.id === id);
    const entry = current.get(id) ?? prior.get(id);
    const owner = yield* rowOwner(id, entry, contract);
    const items = entry
      ? yield* standards(ctx, prior.get(id), current.get(id))
      : yield* authored(ctx, id);
    items.push(...authority.filter((c) => c.row === id));
    const selected: Digest[] = [];
    for (const item of items) {
      if (authority.length && repositoryApproval(item)) continue;
      const claim = yield* settle(subjectsFor, pathId, item);
      yield* unique(seen, claim.id, "claim");
      selected.push(claim.id);
      claims.push(claim);
    }
    const removed = entry ? !current.has(id) : !head.policy.contracts.some((c) => c.id === id);
    rows.push({
      id,
      kind: entry ? "standard" : "contract",
      owner,
      removed,
      claims: selected.sort(),
    });
  }
  return {
    rows: linkApprovals(rows, claims),
    claims: claims.sort((a, b) => compare(a.id, b.id)),
    paths: [...paths.values()],
    sets: [...sets.values()].sort((a, b) => compare(a.id, b.id)),
  };
});

export const plan = Effect.fn("tenet.contracts.plan")(function* (
  project: Project,
  scope: ChecklistPlan["scope"] = "changed",
  previous?: Manifest,
  requested: readonly Digest[] = [],
) {
  const authority = yield* authorityPlan(project);
  const selection = yield* impact(project, scope, previous);
  const result = yield* assemble({
    project,
    authority,
    scopes: new Map(),
    impact: requested.length && selection.empty ? { ...selection, empty: false } : selection,
  });
  includeRequested({ result, requested });
  const gaps = [...project.comparisonGaps];
  if (!result.rows.some((row) => !row.removed))
    gaps.push("No authored contracts or adopted standards");
  for (const claim of result.claims)
    if (claim.blocking && claim.disposition === "gap" && claim.reason) gaps.push(claim.reason);
  const payload: Omit<ChecklistPlan, "id"> = {
    schema: "tenet.plan/3",
    scope,
    ...result,
    attribution: selection.attribution,
    changes: authority.changes,
    gaps: sorted(gaps),
  };
  return seal(payload);
}, Effect.mapError(contractsError));

function applicableRatchet(policy: Policy, rule: Rule) {
  const ratchet = policy.ceiling_ratchet;
  return ratchet?.rules.some((r) => r === rule.clause) ? ratchet : null;
}

function ratchetId(policy: Policy) {
  return fingerprint(policy.ceiling_ratchet ?? null);
}

function rowOwner(
  id: string,
  entry: StandardEntry | undefined,
  contract: Policy["contracts"][number] | undefined,
) {
  const owner = entry?.owner ?? contract?.owner;
  if (!owner || (entry && contract)) return invalid("Ambiguous plan row: " + id);
  return Effect.succeed(owner);
}

function includeRequested({
  result,
  requested,
}: {
  result: Effect.Success<ReturnType<typeof assemble>>;
  requested: readonly Digest[];
}) {
  if (!requested.length) return;
  for (const [index, claim] of result.claims.entries()) {
    if (claim.disposition !== "unaffected" || !requested.includes(claim.id)) continue;
    const members = result.sets.find((s) => s.id === claim.subjects)?.members;
    if (members?.length) result.claims[index] = { ...claim, disposition: "review", reason: null };
  }
}
