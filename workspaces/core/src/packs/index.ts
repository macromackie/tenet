import { Effect } from "effect";
import type * as C from "../contracts/index.ts";
import { standards } from "./catalog.ts";
import { type Analysis, type Check, Inspection } from "./inspection.ts";
import { topology } from "./universal/topology.ts";
import { components, fileCeiling, functionCeiling } from "./universal/rules.ts";
import { hazards } from "./universal/hazards.ts";
import { authority } from "./universal/authority.ts";
import { previews } from "./universal/reshape.ts";
import { examples } from "./universal/examples.ts";
import { orphans } from "./universal/orphans.ts";
import { explicitExports, strictConfig } from "./typescript/rules.ts";
import { packageBoundaries } from "./python/rules.ts";
import { unsafeContainment } from "./rust/rules.ts";
import { plan, decode } from "./native.ts";
import { packError, type ReadError, type PacksError } from "./errors.ts";

export { type PacksError, PackValidationError, PackReadError, PackSyncError } from "./errors.ts";
export { standards };
export { planSync, selectStandards, applySync, SyncPlan, SyncResult } from "./sync.ts";

const checks = new Map<string, Check>([
  ["universal@1#module-dag", topology],
  ["universal@1#acyclic-components", components],
  ["universal@1#file-ceiling", fileCeiling],
  ["universal@1#function-ceiling", functionCeiling],
  ["universal@1#hazard-containment", hazards],
  ["universal@1#policy-authority", authority],
  ["universal@1#canonical-examples", examples],
  ["universal@1#no-orphan-helpers", orphans],
  ["typescript@1#explicit-exports", explicitExports],
  ["typescript@1#strict-tsconfig", strictConfig],
  ["python@1#package-boundaries", packageBoundaries],
  ["rust@1#unsafe-containment", unsafeContainment],
]);

const rules = standards.flatMap((pack) => pack.rules);
for (const { rule, inspect } of previews) {
  rules.push(rule);
  checks.set(rule.clause, inspect);
}

const discovery = Effect.fn("tenet.packs.discovery")(function* (
  ctx: C.Analysis,
  item: C.Obligation,
  rule: C.Rule,
): Effect.fn.Return<C.Observation, ReadError> {
  const { graph, read } = ctx;
  let gaps: readonly string[];
  if (rule.domain === "package") gaps = (yield* read.get(graph.packages, ".")).gaps;
  else if (rule.domain === "component") gaps = (yield* read.get(graph.runtimeComponents, ".")).gaps;
  else gaps = (yield* read.get(graph.facts, item.target)).gaps;
  const gap = gaps.join("\n") || "Could not establish coverage for " + item.subject;
  return { id: item.id, support: { subject: item.subject }, failures: [], gap };
});

export const analyzers = {
  inspect: Effect.fn("tenet.packs.inspect")(function* (
    ctx: Analysis,
    item: C.Obligation,
  ): Effect.fn.Return<C.Observation, ReadError> {
    const rule = rules.find((r) => r.clause === item.clause);
    const inspect = checks.get(item.clause);
    const unknown = {
      id: item.id,
      support: null,
      failures: [],
      gap: "Unknown embedded rule " + item.clause,
    };
    if (!rule || item.binding.kind !== "embedded" || item.binding.rule !== item.clause)
      return unknown;
    if (item.scope === "discovery") return yield* discovery(ctx, item, rule);
    if (!inspect) return unknown;
    const check = new Inspection(ctx, item, rule);
    yield* inspect(check);
    return check.result();
  }, Effect.mapError(packError)),
  plan,
  decode,
} satisfies C.Analyzers<PacksError>;
