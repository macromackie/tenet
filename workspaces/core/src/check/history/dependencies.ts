import type { AnalysisEngineShape } from "./run-store.ts";
import { Effect, Schema } from "effect";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import {
  Cell,
  semanticStandard,
  type ChecklistPlan,
  type PlanClaim,
  type View,
} from "../../contracts/index.ts";
import { nodeMetadata, extractorVersion, type Boundary } from "../../graph/index.ts";
import type { Menu, ProbeReceipt, ProbeState } from "../../tools/index.ts";
import { policyFacts, seen, type Observations } from "./observed-inputs.ts";
import {
  Fact,
  type Add,
  order,
  writer,
  reviewFacts,
  scopeFacts,
  claimPaths,
  GraphFacts,
  type Inputs,
} from "./invalidation.ts";
import { failure, type CheckError } from "../evidence/check-errors.ts";
import type { Roots } from "./sealed-run.ts";

export const DependencyManifest = Schema.Struct({
  schema: Schema.Literal("tenet.inputs/2"),
  claim: Digest,
  cell: Cell,
  scope: Schema.Literals(["changed", "all"]),
  deterministic: Schema.optionalKey(Schema.Boolean),
  facts: Schema.Array(Fact),
  closed: Schema.Boolean,
});
export type DependencyManifest = typeof DependencyManifest.Type;
export function claimRoot(m: DependencyManifest) {
  if (!m.deterministic) return fingerprint(["tenet.inputs/2", m]);
  // The archive precheck still reads reviewer metadata from the manifest.
  const facts = m.facts.filter((f) => !["review", "model", "effort"].includes(f.kind));
  return fingerprint(["tenet.inputs/2", { ...m, facts }]);
}
export function rowRoots(plan: ChecklistPlan, claims: Roots["claims"]) {
  const index = new Map(claims.map((c) => [c.id, c.root]));
  const states = new Map(plan.claims.map((c) => [c.id, c.disposition]));
  return plan.rows.map((r) => ({
    id: r.id,
    root: fingerprint([
      "row/2",
      r.id,
      r.claims.toSorted().map((id) => [id, index.get(id) ?? null, states.get(id) ?? null]),
    ]),
  }));
}
function embedded(add: Add, side: string, view: View) {
  add("relation", side + "/snapshot", [extractorVersion, view.snapshot.id]);
  for (const { lane, path, entry } of view.snapshot.manifest.members) {
    if (lane === "generated")
      add(entry ? "generated input" : "missing generated input", side + "/" + path, entry);
  }
}
function paths(add: Add, view: View, side: string, b: Boundary) {
  const { roots, imports, callers, implementations, candidates } = b;
  const all = new Set([...roots, ...imports, ...callers, ...implementations, ...candidates]);
  const generated = new Set(
    view.snapshot.manifest.members.filter((m) => m.lane === "generated").map((m) => m.path),
  );
  for (const path of all) {
    const entry = view.snapshot.projectedFile(path);
    const lane = generated.has(path) ? "generated" : "ordinary";
    add("file", side + "/" + lane + "/" + path, entry);
    if (lane === "generated")
      add(entry ? "generated input" : "missing generated input", side + "/" + path, entry);
  }
  for (const path of b.implementations) add("implementation", side + "/" + path, true);
  add("relation", side + "/closure", [extractorVersion, b]);
  if (b.widened !== "none") add("relation", side + "/widened", view.snapshot.id);
  return all;
}
function compact(side: string, facts: Map<string, Fact>) {
  const groups = Map.groupBy(facts.values(), (fact) => fact.kind);
  const result: Fact[] = [];
  for (const [kind, items] of groups) {
    if (items.length <= 32) result.push(...items);
    else
      result.push({
        kind,
        key: side + "/" + kind + " set",
        value: fingerprint(["facts/1", items.sort(order)]),
      });
  }
  return result;
}

type RelationInputs = Pick<Inputs, "project" | "plan" | "cache" | "fresh">;
type Selection = { roots: string[]; key: Digest };
const selections = new WeakMap<ChecklistPlan, Map<string, Selection>>();
function selection(ctx: RelationInputs, side: "head" | "base", c: PlanClaim) {
  const snapshot = ctx.project[side].snapshot.id;
  const sets = selections.getOrInsertComputed(ctx.plan, () => new Map());
  const group = JSON.stringify([side, snapshot, c.governed, c.impact, c.policyPaths]);
  return sets.getOrInsertComputed(group, () => {
    const roots = [...new Set(claimPaths(ctx.plan, c))].sort();
    return { roots, key: fingerprint([extractorVersion, side, snapshot, roots]) };
  });
}
const relations = Effect.fnUntraced(function* (
  ctx: RelationInputs,
  side: "head" | "base",
  c: PlanClaim,
) {
  const view = ctx.project[side];
  const { roots, key } = selection(ctx, side, c);
  const existing = ctx.cache?.get(key);
  if (existing) return yield* existing;
  const compute = graphFacts(view, side, roots);
  const analysis = view.analysis;
  const result =
    analysis && !ctx.fresh && !ctx.project.comparisonGaps.length
      ? analysis(["relations/1", key], GraphFacts, compute, "relations")
      : compute;
  const cache = ctx.cache;
  if (!cache) return yield* result;
  const shared = yield* Effect.cached(
    result.pipe(Effect.onError(() => Effect.sync(() => cache.delete(key)))),
  );
  return yield* cache.getOrInsert(key, shared);
});

type Warm = Parameters<AnalysisEngineShape["prewarmClaims"]>[0];
export const prewarmRelations = Effect.fnUntraced(function* <E = never>(
  input: Warm,
  flush?: Effect.Effect<void, E>,
) {
  const open = new Set(input.openClaims);
  const ctx: RelationInputs = { ...input, cache: new Map() };
  for (const c of input.plan.claims) {
    if (!open.has(c.id) || wholeSnapshot(c) || c.binding.kind === "native") continue;
    for (const side of ["head", "base"] as const) {
      yield* relations(ctx, side, c).pipe(Effect.ignore);
      if (flush) yield* flush;
    }
  }
});

const graphFacts = Effect.fnUntraced(function* (view: View, side: string, roots: string[]) {
  const facts = new Map<string, Fact>(),
    add = writer(facts);
  const { value: b, gaps } = yield* view.graph.closure(roots).pipe(Effect.mapError(failure));
  const files = paths(add, view, side, b);
  const unresolved = new Set(gaps);
  for (const path of b.configs.filter((p) => !files.has(p))) {
    const entry = view.snapshot.projectedFile(path);
    const data = yield* nodeMetadata({ path, graph: view.graph }).pipe(Effect.mapError(failure));
    add("configuration", side + "/" + path, entry && data ? [entry.mode, data.resolution] : entry);
  }
  for (const path of new Set([...roots, ...b.imports, ...b.callers, ...b.implementations])) {
    const callers = yield* view.graph.reverse(path).pipe(Effect.mapError(failure));
    callers.gaps.forEach((gap) => unresolved.add(gap));
    for (const caller of callers.value) add("caller", side + "/" + caller + " → " + path, true);
  }
  add("relation", side + "/gaps", [...unresolved]);
  return { facts: compact(side, facts), closed: !unresolved.size && b.widened === "none" };
});
type Use = Menu["consumers"][number];
function nativeProof(ctx: Inputs, add: Add, use: Use, receipt: ProbeReceipt) {
  const { inputs, key, exit, covered } = receipt;
  const target = ctx.menu.targets.find((t) => t.id === use.target);
  add("tool inputs", use.target, [key, inputs]);
  const ids = new Set(covered);
  return target?.key === key && exit !== null && use.subjects.every((s) => ids.has(s));
}
function consultedProbe(state: ProbeState, use: Use, consulted: Set<Digest>) {
  return use.use !== "context" || (state.state === "settled" && consulted.has(state.object));
}
function probeFact(ctx: Inputs, add: Add, use: Use, state: ProbeState, native: boolean) {
  add("probe", use.target + "/" + use.use, [use, state.state === "settled" ? state.object : null]);
  if (state.state !== "settled" || state.receipt.gaps.length) return false;
  return !native || nativeProof(ctx, add, use, state.receipt);
}
function probeIndex(menu: Menu) {
  const byClaim = Map.groupBy(menu.consumers, (u) => u.claim);
  const contexts = new Map<Digest, Use>();
  for (const use of menu.consumers)
    if (use.use === "context") contexts.getOrInsert(use.target, use);
  return { byClaim, contexts };
}
const menus = new WeakMap<Menu, ReturnType<typeof probeIndex>>();
function receipts(observations: Observations, contexts: Map<Digest, Use>, uses: Use[]) {
  const consulted = new Set(observations.evidence.flatMap((e) => (e.receipt ? [e.receipt] : [])));
  for (const q of observations.consultations) if (q.receipt) consulted.add(q.receipt);
  if (!consulted.size) return consulted;
  const targets = new Set(uses.map((u) => u.target));
  for (const [id, use] of contexts) if (!targets.has(id)) uses.push(use);
  return consulted;
}
const probes = Effect.fnUntraced(function* (
  add: Add,
  ctx: Inputs,
  c: PlanClaim,
  observations: Observations,
) {
  const { byClaim, contexts } = menus.getOrInsertComputed(ctx.menu, probeIndex);
  const uses = [...(byClaim.get(c.id) ?? [])];
  let closed = c.binding.kind !== "native" || uses.some((u) => u.use === "predicate");
  const consulted = receipts(observations, contexts, uses);
  for (const use of uses) {
    if (use.use === "context" && !consulted.size) continue;
    const state = yield* ctx.probes.peek(use.target).pipe(Effect.mapError(failure));
    if (!consultedProbe(state, use, consulted)) continue;
    if (!probeFact(ctx, add, use, state, c.binding.kind === "native")) closed = false;
    if (state.state === "settled") consulted.delete(state.object);
  }
  return closed && !consulted.size;
});
function wholeSnapshot(c: PlanClaim) {
  return c.binding.kind === "embedded" || semanticStandard(c);
}
const sides = ["head", "base"] as const;
const graphBoundary = Effect.fnUntraced(function* (
  ctx: Inputs,
  c: PlanClaim,
  facts: Map<string, Fact>,
  staging: boolean,
) {
  let closed = c.disposition !== "gap" && !ctx.project.comparisonGaps.length;
  if (wholeSnapshot(c) || c.binding.kind === "native") return closed;
  for (const side of sides) {
    const graph = yield* relations(ctx, side, c);
    if (!graph.closed && staging) return false;
    closed &&= graph.closed;
    for (const fact of graph.facts) facts.set(fact.kind + "/" + fact.key, fact);
  }
  return closed;
});

function bindPolicy({ project }: Inputs, add: Add, c: PlanClaim) {
  for (const side of sides) {
    policyFacts(add, side, project[side], c);
    if (wholeSnapshot(c)) embedded(add, side, project[side]);
  }
}
export const dependencies = Effect.fn("tenet.check.dependencies")(function* (
  ctx: Inputs,
  c: PlanClaim,
  input: Observations | { stage: () => Observations },
): Effect.fn.Return<DependencyManifest, CheckError> {
  const facts = new Map<string, Fact>(),
    add = writer(facts, ctx.policyCache);
  const { plan, project, verifier } = ctx;
  const staging = "stage" in input;
  let closed = yield* graphBoundary(ctx, c, facts, staging);
  // Rechecks need the reasons for an open boundary. Publication only stores closed proofs.
  if (closed || !staging) {
    const observations = staging ? input.stage() : input;
    scopeFacts(add, ctx, c);
    add("seed", "revision", project.seed?.snapshot.id ?? null);
    reviewFacts(add, verifier);
    bindPolicy(ctx, add, c);
    if (!(yield* probes(add, ctx, c, observations))) closed = false;
    if (closed || !staging) yield* seen(add, ctx, observations);
  }
  return {
    schema: "tenet.inputs/2",
    claim: c.id,
    cell: c.cell,
    scope: plan.scope,
    deterministic: c.binding.kind !== "semantic",
    facts: [...facts.values()].sort(order),
    closed,
  };
});
