import { Effect } from "effect";
import { Digest, fingerprint, type Json } from "../../snapshot/index.ts";
import type { Binding, Cell } from "./plan-schema.ts";
import { ancestors, type PackId } from "../policy/tenet-config.ts";
import type { Predicate, Context } from "./claim-context.ts";
import { sorted, affected } from "./change-impact.ts";
import { select, selection, localRule, repositoryRule } from "./subjects.ts";
import { exampleRule, nominations } from "./example-claims.ts";
import { invalid, type ReadError } from "../policy/errors.ts";
import type { Rule, Policy } from "../policy/policy-schema.ts";
import { unique } from "../policy/policy-values.ts";

export type StandardEntry = { rule: Rule; digest: Digest; owner: PackId };

export const standardInventory = Effect.fnUntraced(function* (policy: Policy) {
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

function applicableRatchet(policy: Policy, rule: Rule) {
  const ratchet = policy.ceiling_ratchet;
  return ratchet?.rules.some((r) => r === rule.clause) ? ratchet : null;
}

function ratchetId(policy: Policy) {
  return fingerprint(policy.ceiling_ratchet ?? null);
}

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
  return repositoryRule(rule) ? "set" : "each";
}

const lostTargets = Effect.fnUntraced(function* (ctx: Context, cell: Cell, rule: Rule) {
  if (!cell.endsWith("/head") || !ctx.impact.removed.length) return [];
  if (rule.binding === "semantic") return ctx.impact.removed;
  if (ctx.impact.full) return [];
  const baseline = cell === "head/head" ? "head/base" : "base/base";
  const before = yield* select(ctx.project, baseline, rule);
  const eligible = new Set(before.paths);
  return ctx.impact.removed.filter((p) => eligible.has(p));
});

const standard = Effect.fnUntraced(function* (
  ctx: Context,
  entry: StandardEntry,
  cell: Cell,
  force: boolean,
): Effect.fn.Return<Predicate[], ReadError> {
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
  const claim: Predicate = {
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
  if (rule.clause === exampleRule && claim.members.length) return yield* nominations(ctx, claim);
  return [claim];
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

export const standardPredicates = Effect.fnUntraced(function* (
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
  return results.flat();
});
