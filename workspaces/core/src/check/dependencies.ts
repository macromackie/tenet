import { Effect, Schema } from "effect";
import { Digest, fingerprint, type Json } from "../snapshot/index.ts";
import {
  Cell,
  semanticStandard,
  type ChecklistPlan,
  type PlanClaim,
  type Project,
  type View,
} from "../contracts/index.ts";
import { nodeMetadata, extractorVersion, type Boundary } from "../graph/index.ts";
import type { Probes, Menu } from "../tools/index.ts";
import type { Verifier } from "./identity.ts";
import { seen, type Observations } from "./seen.ts";
import type { Evidence } from "./evidence.ts";
import { order } from "./invalidation.ts";
import { failure } from "./errors.ts";
export const Fact = Schema.Struct({
  kind: Schema.NonEmptyString,
  key: Schema.NonEmptyString,
  value: Digest,
});
export type Fact = typeof Fact.Type;
export const DependencyManifest = Schema.Struct({
  schema: Schema.Literal("tenet.inputs/2"),
  claim: Digest,
  cell: Cell,
  scope: Schema.Literals(["changed", "all"]),
  facts: Schema.Array(Fact),
  closed: Schema.Boolean,
});
export type DependencyManifest = typeof DependencyManifest.Type;
export const Roots = Schema.Struct({
  claims: Schema.Array(
    Schema.Struct({ id: Digest, root: Digest, record: Digest, observations: Digest }),
  ),
  rows: Schema.Array(Schema.Struct({ id: Schema.String, root: Digest })),
});
export type Roots = typeof Roots.Type;
export function claimRoot(m: DependencyManifest) {
  return fingerprint(["tenet.inputs/2", m]);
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
type Add = (kind: string, key: string, value: Json) => void;
type GraphFacts = { facts: Fact[]; closed: boolean };
export type Inputs = {
  previous?: import("./history.ts").Archive | null;
  comparisons?: ReadonlyMap<string, import("./history.ts").Archive>;
  project: Project;
  plan: ChecklistPlan;
  menu: Menu;
  probes: Probes;
  verifier: Verifier;
  store?: Pick<import("./ports.ts").RunStoreShape, "read" | "verifiedProof">;
  cache?: Map<Digest, GraphFacts>;
};
function writer(facts: Map<string, Fact>): Add {
  return (kind, key, raw) => {
    const value = fingerprint(["fact/2", kind, key, raw]);
    facts.set(kind + "/" + key, { kind, key, value });
  };
}
function policy(add: Add, side: string, view: View, c: PlanClaim) {
  const p = view.policy;
  for (const contract of p.contracts)
    if (c.policyPaths.includes(contract.path) || contract.id === c.row) {
      const key = side + "/" + contract.id;
      add("policy", key, [
        contract.sourceHash,
        contract.shared,
        contract.sections,
        contract.governs,
        contract.owner,
        contract.example,
        contract.topologyDigest ?? null,
        contract.clauses,
      ]);
    }
  add("authority", side, [p.config, p.topology, p.decisions ?? [], p.ceiling_ratchet ?? null]);
  add("roles", side, p.config?.roles ?? null);
  add("checker", side, c.binding);
}
function embedded(add: Add, side: string, view: View) {
  add("relation", side + "/snapshot", [extractorVersion, view.snapshot.id]);
  for (const { lane, path, entry } of view.snapshot.manifest.members) {
    if (lane === "generated")
      add(entry ? "generated input" : "missing generated input", side + "/" + path, entry);
  }
}
function paths(add: Add, view: View, side: string, b: Boundary) {
  const all = new Set([
    ...b.roots,
    ...b.imports,
    ...b.callers,
    ...b.implementations,
    ...b.candidates,
  ]);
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

const relations = Effect.fnUntraced(function* (ctx: Inputs, side: "head" | "base", c: PlanClaim) {
  const view = ctx.project[side];
  const roots = [
    ...new Set([
      ...ctx.plan.paths
        .filter((s) => s.id === c.governed || s.id === c.impact)
        .flatMap((s) => s.paths),
      ...c.policyPaths,
    ]),
  ].sort();
  const key = fingerprint([side, view.snapshot.id, roots]);
  const existing = ctx.cache?.get(key);
  if (existing) return existing;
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
  const result = { facts: compact(side, facts), closed: !unresolved.size && b.widened === "none" };
  ctx.cache?.set(key, result);
  return result;
});
function nativeProof(
  ctx: Inputs,
  add: Add,
  use: Menu["consumers"][number],
  receipt: import("../tools/index.ts").ProbeReceipt,
) {
  const { inputs, key, exit, covered } = receipt;
  const target = ctx.menu.targets.find((t) => t.id === use.target);
  add("tool inputs", use.target, [key, inputs]);
  const ids = new Set(covered);
  return target?.key === key && exit !== null && use.subjects.every((s) => ids.has(s));
}
function consultedProbe(
  state: import("../tools/index.ts").ProbeState,
  use: Menu["consumers"][number],
  consulted: Set<Digest>,
) {
  return use.use !== "context" || (state.state === "settled" && consulted.has(state.object));
}
function probeFact(
  ctx: Inputs,
  add: Add,
  use: Menu["consumers"][number],
  state: import("../tools/index.ts").ProbeState,
  native: boolean,
) {
  add("probe", use.target + "/" + use.use, [use, state.state === "settled" ? state.object : null]);
  if (state.state !== "settled" || state.receipt.gaps.length) return false;
  return !native || nativeProof(ctx, add, use, state.receipt);
}
function receipts(observations: Observations, ctx: Inputs, uses: Menu["consumers"][number][]) {
  const consulted = new Set(observations.evidence.flatMap((e) => (e.receipt ? [e.receipt] : [])));
  for (const q of observations.consultations) if (q.receipt) consulted.add(q.receipt);
  const targets = new Set(uses.map((u) => u.target));
  for (const u of ctx.menu.consumers)
    if (u.use === "context" && !targets.has(u.target) && consulted.size) {
      targets.add(u.target);
      uses.push(u);
    }
  return consulted;
}
const probes = Effect.fnUntraced(function* (
  add: Add,
  ctx: Inputs,
  c: PlanClaim,
  observations: Observations,
) {
  const uses = ctx.menu.consumers.filter((u) => u.claim === c.id);
  let closed = c.binding.kind !== "native" || uses.some((u) => u.use === "predicate");
  const consulted = receipts(observations, ctx, uses);
  for (const use of uses) {
    if (use.use === "context" && !consulted.size) continue;
    const state = yield* ctx.probes.peek(use.target).pipe(Effect.mapError(failure));
    if (!consultedProbe(state, use, consulted)) continue;
    if (!probeFact(ctx, add, use, state, c.binding.kind === "native")) closed = false;
    if (state.state === "settled") consulted.delete(state.object);
  }
  return closed && !consulted.size;
});
function review(add: Add, verifier: Verifier) {
  add("review", "engine", [
    verifier.engine,
    verifier.trust,
    verifier.skills,
    verifier.tools,
    verifier.settings,
    "1.10.0",
  ]);
  for (const [name, choice] of Object.entries({
    coordinator: verifier.coordinator,
    worker: verifier.worker,
  })) {
    add("model", name, [choice.provider, choice.modelId]);
    add("effort", name, choice.effort);
  }
}
function wholeSnapshot(c: PlanClaim) {
  return c.binding.kind === "embedded" || semanticStandard(c);
}
export const dependencies = Effect.fn("tenet.check.dependencies")(function* (
  ctx: Inputs,
  c: PlanClaim,
  input: readonly Evidence[] | Observations,
): Effect.fn.Return<DependencyManifest, import("./errors.ts").CheckError> {
  const facts = new Map<string, Fact>(),
    add = writer(facts);
  const { plan, project, verifier } = ctx;
  add("scope", c.cell + "/" + c.id, [
    plan.scope,
    project.revision.baseSha,
    c,
    plan.changes.filter((x) => x.clause === c.clause),
  ]);
  add("seed", "revision", project.seed?.snapshot.id ?? null);
  review(add, verifier);
  let closed = c.disposition !== "gap" && !project.comparisonGaps.length;
  const sides: ("head" | "base")[] = ["head", "base"];
  for (const side of sides) {
    policy(add, side, project[side], c);
    // Built-in evidence can depend on any file, including the absence of a surviving check.
    if (wholeSnapshot(c)) {
      embedded(add, side, project[side]);
      continue;
    }
    if (c.binding.kind === "native") continue;
    const graph = yield* relations(ctx, side, c);
    for (const fact of graph.facts) facts.set(fact.kind + "/" + fact.key, fact);
    closed &&= graph.closed;
  }
  const observations = normalize(input);
  yield* seen(add, ctx, observations);
  if (!(yield* probes(add, ctx, c, observations))) closed = false;
  return {
    schema: "tenet.inputs/2",
    claim: c.id,
    cell: c.cell,
    scope: plan.scope,
    facts: [...facts.values()].sort(order),
    closed,
  };
});
function normalize(input: readonly Evidence[] | Observations): Observations {
  return "evidence" in input
    ? input
    : { workers: [], evidence: input, consultations: [], deliveries: [] };
}
