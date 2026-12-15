import { Effect } from "effect";
import * as C from "../contracts/index.ts";
import { standards } from "./catalog.ts";
import { type Analysis, type Check, Inspection } from "./inspection.ts";
import { topology } from "./universal/topology.ts";
import {
  components,
  fileCeiling,
  functionCeiling,
  fileSize,
  functionSize,
} from "./universal/rules.ts";
import { hazards } from "./universal/hazards.ts";
import { authority, inspectRoles } from "./universal/authority.ts";
import { previews } from "./universal/reshape.ts";
import { examples } from "./universal/examples.ts";
import { orphans } from "./universal/orphans.ts";
import { explicitExports, strictConfig } from "./typescript/rules.ts";
import { packageBoundaries } from "./python/rules.ts";
import { unsafeContainment } from "./rust/rules.ts";
import { plan, decode } from "./native.ts";
import { packError, type ReadError, type PacksError } from "./errors.ts";

export { type PacksError, PackValidationError, PackReadError, PackSyncError } from "./errors.ts";
export { implementation } from "./catalog.ts";
export { standards };
export { planSync, syncNotes, selectStandards, applySync, SyncPlan, SyncResult } from "./sync.ts";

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
  const coverage = Effect.fnUntraced(function* () {
    if (rule.domain === "package") return yield* read.get(graph.packages, ".");
    if (rule.domain === "component") return yield* read.get(graph.runtimeComponents, ".");
    return yield* read.get(graph.facts, item.target);
  });
  const { gaps, issues = [] } = yield* coverage();
  const gap = gaps.join("\n") || "Could not establish coverage for " + item.subject;
  return { id: item.id, support: { subject: item.subject, issues }, failures: [], gap };
});

const inspectRule = Effect.fn("tenet.packs.inspect")(function* (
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
  if (item.scope === "roles") yield* inspectRoles(check, inspectRule);
  else if (item.measurementGap) check.gaps.add(item.measurementGap);
  else if (item.ratchet) yield* ratcheted(check, item.ratchet);
  else if (useSelectedRole(check)) yield* strictProduction(check);
  else yield* inspect(check);
  return check.result();
});

export const analyzers = {
  inspect: (ctx: Analysis, item: C.Obligation) =>
    inspectRule(ctx, item).pipe(Effect.mapError(packError)),
  plan,
  decode,
} satisfies C.Analyzers<PacksError>;

function useSelectedRole(check: Inspection) {
  if (!C.CeilingRule.literals.some((rule) => rule === check.item.clause)) return false;
  // Cross-policy subjects carry the governing role. The source graph can already
  // reflect a reclassification that this comparison is meant to review.
  if (check.item.cell === "base/head" || check.item.cell === "head/base") return true;
  return C.explicitRoles(check.ctx.policy.config?.roles)(check.path)[0] === "production";
}

const strictProduction = Effect.fnUntraced(function* (check: Inspection) {
  const { read, graph } = check.ctx;
  const facts = check.resolved(yield* read.get(graph.metrics, check.path));
  if (!facts) return;
  if (check.item.scope === "file") {
    check.support.lines = facts.lines;
    return fileSize(check, check.path, facts.lines);
  }
  const symbol = facts.symbols.find((s) => s.id === check.item.subject);
  if (!symbol) return void check.gaps.add("Missing symbol " + check.item.subject);
  check.support.lines = symbol.lines;
  functionSize(check, symbol);
});

const ratcheted = Effect.fnUntraced(function* (check: Inspection, context: C.RatchetContext) {
  const { read, graph } = check.ctx;
  const { evidence, outcome } = context;
  const { actual, allowed, nominal } = evidence;
  const { value } = yield* read.get(graph.facts, check.path);
  const symbol = value?.symbols.find((s) => s.id === check.item.subject);
  check.support.ceiling = evidence;
  check.support.outcome = outcome;
  if ((nominal === 300 ? value?.lines : symbol?.lines) !== actual) {
    check.gaps.add("Cannot reproduce the measured ceiling subject");
    return;
  }
  if (outcome === "unverified")
    check.gaps.add("Missing seed or comparison history for the size ratchet");
  else if (actual > allowed)
    check.fail(
      symbol ?? check.path,
      actual + " lines exceed the adopted ceiling of " + allowed,
      "The change increases size debt.",
      check.item.subject,
    );
  else if (actual > nominal)
    check.support.advisory = actual - nominal + " lines of existing size debt";
});
