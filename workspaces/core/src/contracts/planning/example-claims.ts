import { Effect } from "effect";
import { posix } from "node:path";
import { fingerprint } from "../../snapshot/index.ts";
import { sortedText } from "../policy/policy-values.ts";
import { invalid } from "../policy/errors.ts";
import { policyPaths } from "../policy/requirements.ts";
import type { Context, Predicate } from "./claim-context.ts";
import { affected } from "./change-impact.ts";
import type { Cell } from "./plan-schema.ts";

export const exampleRule = "universal@1#canonical-examples";

// Use the planner's claim/2 identity. Edits change the requirement and receipt,
// while the same contract and path keep their claim across runs.
function nominationKey(contract: string, path: string) {
  return JSON.stringify([contract, path]);
}

export function exampleClaimId(cell: Cell, contract: string, path: string) {
  const targetKey = nominationKey(contract, path);
  return fingerprint(["claim/2", exampleRule, exampleRule, cell, "contract", targetKey]);
}

export function examplePaths(ctx: Context) {
  const paths = new Set<string>();
  for (const index of [ctx.authority.base, ctx.authority.head]) {
    for (const doc of index.policy.contracts) {
      if (!doc.example) continue;
      const path = posix.join(doc.root, doc.example);
      if (
        ctx.impact.paths.has(path) ||
        policyPaths(index, doc).some((p) => ctx.impact.paths.has(p))
      )
        paths.add(path);
    }
  }
  return paths;
}

const nominationImpact = Effect.fnUntraced(function* (
  ctx: Context,
  target: string,
  policy: readonly string[],
  force: boolean,
) {
  const change = ctx.impact;
  const inputs = affected(change, [target], policy, force);
  if (change.full || !change.paths.has(target)) return inputs;
  // A removed import can explain the impact only in the earlier snapshot.
  const paths = new Set(inputs);
  for (const view of [ctx.project.base, ctx.project.head]) {
    const reached = new Set([target]);
    for (const path of reached) {
      if (!view.snapshot.projectedFile(path)) continue;
      for (const { to } of (yield* view.graph.imports(path)).value)
        if (to && change.paths.has(to)) reached.add(to);
    }
    for (const path of affected(change, [...reached], [], false)) paths.add(path);
  }
  return sortedText([...paths]);
});

export const nominations = Effect.fnUntraced(function* (ctx: Context, claim: Predicate) {
  const index = claim.cell.startsWith("head/") ? ctx.authority.head : ctx.authority.base;
  const results: Predicate[] = [];
  for (const member of claim.members) {
    const doc = index.policy.contracts.find((c) => c.id === member.id);
    if (!doc) return yield* invalid("Unknown nomination " + member.id);
    const policy = sortedText([...claim.policyPaths, ...policyPaths(index, doc)]);
    results.push({
      ...claim,
      targetKey: nominationKey(doc.id, member.target),
      requirement: fingerprint([claim.requirement, doc.sourceHash, member]),
      policyPaths: policy,
      members: [member],
      governed: [member.target],
      impact: yield* nominationImpact(ctx, member.target, policy, claim.force),
    });
  }
  return results;
});
