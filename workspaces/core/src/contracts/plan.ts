import { Effect, Schema } from "effect";
import { isDeepStrictEqual } from "node:util";
import { fingerprint, type Chunks } from "../kernel/index.ts";
import type { Project } from "./index.ts";
import { inventoryKey, inventoryVersion } from "./key.ts";
import { Inventory, compile } from "./inventory.ts";
import { type Mode, type Scope, withSide } from "./obligation.ts";

const retained = new Set([
  "mechanical.embedded",
  "graph.role",
  "graph.metrics",
  "graph.packages",
  "graph.imports",
  "graph.runtimeComponents",
  "graph.owner",
  "graph.facts",
]);

function select(name: string) {
  if (retained.has(name)) return "retain";
  return name.startsWith("graph.") ? "transient" : "regular";
}

const Plan = Schema.fromJsonString(Inventory);
const restore = Effect.fnUntraced(
  function* (text: string, project: Project, mode: Mode, scope: Scope) {
    const plan = yield* Schema.decodeUnknownEffect(Plan, { onExcessProperty: "error" })(text);
    if (!matches(plan, project, mode, scope) || !disjoint(plan)) return;
    for (const { id, cell, clause, scope, subject } of plan.items)
      if (id !== fingerprint({ cell, clause, scope, subject })) return;
    return { ...plan, items: plan.items.map(withSide) };
  },
  Effect.orElseSucceed(() => undefined),
);

const startBatches = Effect.fnUntraced(function* (
  project: Project,
  scope: Scope,
  mode: Mode,
  clauses: readonly string[] | undefined,
  implementation: string,
  key: ReturnType<typeof fingerprint>,
) {
  const views = new Set([project.head.runtime, project.base.runtime]);
  let index = 0;
  for (const runtime of views) {
    // This index only supplies candidates for red-green validation after an edit.
    const previous = fingerprint([
      "prior/1",
      project.root,
      project.comparison ?? "base",
      project.seed?.snapshot.id ?? null,
      project.base.policy.digest,
      project.head.policy.digest,
      implementation,
      mode,
      scope,
      clauses ?? null,
      index,
    ]);
    yield* runtime.beginBatch(fingerprint(["queries/2", key, index++]), previous, select);
  }
  return Effect.forEach(views, (rt) => rt.saveBatch(), { discard: true });
});

export const preparePlan = Effect.fn("tenet.contracts.preparePlan")(function* (
  project: Project,
  scope: Scope,
  mode: Mode,
  clauses: readonly string[] | undefined,
  chunks: Chunks | undefined,
  implementation: string,
) {
  if (!chunks || mode === "reshape")
    return { inventory: yield* compile(project, scope, mode, clauses), save: Effect.void };
  const key = yield* inventoryKey(project, scope, mode, clauses, implementation);
  const save = yield* startBatches(project, scope, mode, clauses, implementation, key);
  const id = fingerprint(["contracts.compile", inventoryVersion, key]);
  const text = yield* chunks.read(id);
  const cached = text ? yield* restore(text, project, mode, scope) : undefined;
  yield* Effect.annotateCurrentSpan("inventory.reused", !!cached);
  const inventory = cached ?? (yield* compile(project, scope, mode, clauses));
  if (!cached)
    yield* Schema.encodeEffect(Plan)(inventory).pipe(
      Effect.flatMap((value) => chunks.write(id, value)),
      Effect.ignore,
    );
  return { inventory, save };
});

function matches(plan: Inventory, project: Project, mode: Mode, scope: Scope) {
  if (
    plan.mode !== mode ||
    !isDeepStrictEqual(plan.scope, scope) ||
    plan.snapshot !== project.head.snapshot.id ||
    plan.baseSnapshot !== project.base.snapshot.id ||
    plan.policy !== project.head.policy.digest ||
    plan.basePolicy !== project.base.policy.digest ||
    (plan.comparison ?? "base") !== (project.comparison ?? "base")
  )
    return false;
  return true;
}

function disjoint(plan: Inventory) {
  const groups = new Map<string, Set<string>>();
  for (const { cell, clause, scope, subjects } of plan.omitted ?? []) {
    if (plan.mode !== "mechanical") return false;
    const members = groups.getOrInsertComputed(
      JSON.stringify([cell, clause, scope]),
      () => new Set(),
    );
    for (const subject of subjects) {
      if (members.has(subject)) return false;
      members.add(subject);
    }
  }
  if (
    groups.size &&
    plan.items.some(({ cell, clause, scope, subject }) =>
      groups.get(JSON.stringify([cell, clause, scope]))?.has(subject),
    )
  )
    return false;
  return true;
}
