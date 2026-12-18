import { Effect, Schema as S } from "effect";
import { fingerprint, type Json } from "../snapshot/index.ts";
import type { Inputs } from "./dependencies.ts";
import { Evidence } from "./evidence.ts";
import { Consultation, Delivery } from "./consultations.ts";
import { changes } from "./diff.ts";
import { searchDomain, searchVersion } from "./search.ts";
import type { Claim, ChecklistDoc } from "./types.ts";
import type { RunStoreShape } from "./ports.ts";

export const Observations = S.Struct({
  workers: S.Array(S.Struct({ conversation: S.Natural, effort: S.NonEmptyString })),
  evidence: S.Array(Evidence),
  consultations: S.Array(Consultation),
  deliveries: S.Array(Delivery),
});
export type Observations = typeof Observations.Type;
type Add = (kind: string, key: string, value: Json) => void;

export function observations(doc: ChecklistDoc, c: Claim): Observations {
  const conversations = new Set(
    doc.batches.filter((b) => b.parts.some((p) => p.claim === c.id)).map((b) => b.conversation),
  );
  for (const e of doc.evidence)
    if (!e.origin && e.claim === c.id && e.conversation) conversations.add(e.conversation);
  const semantic = doc.decisions.some((d) => d.part.claim === c.id);
  if (semantic) conversations.add(1);
  const consultations = (doc.consultations ?? []).filter(
    (q) =>
      q.claims.some((p) => p.claim === c.id) ||
      (conversations.has(q.conversation) &&
        !(q.conversation === 1 && q.kind === "probe" && !q.claims.length)),
  );
  const ids = new Set(consultations.map((q) => q.id));
  return {
    workers: doc.batches
      .filter((b) => conversations.has(b.conversation))
      .map(({ conversation, effort }) => ({ conversation, effort })),
    evidence: doc.evidence.filter(
      (e) =>
        e.claim === c.id ||
        (!e.origin && !!e.conversation && conversations.has(e.conversation) && e.kind !== "probe"),
    ),
    consultations,
    deliveries: (doc.deliveries ?? []).filter((d) => d.consultations.some((id) => ids.has(id))),
  };
}
function domain(ctx: Inputs, q: Consultation) {
  const view = ctx.project[q.side].snapshot;
  if (q.search) return [searchVersion, searchDomain(view, q.search)];
  if (q.kind === "graph" || q.kind === "diff" || q.kind === "history")
    return [ctx.project.base.snapshot.id, ctx.project.head.snapshot.id];
  if (q.path) return view.projectedFile(q.path);
  if (q.kind === "probe") return q.receipt ?? null;
  if (q.kind === "delegate" || q.kind === "subjects") return q.claims.map((p) => p.claim);
  return view.id;
}
function legacy(add: Add, ctx: Inputs, e: Evidence) {
  const { snapshot } = ctx.project[e.side];
  const path = e.location?.path;
  const key = e.side + "/" + e.kind + "/" + (path ?? "domain") + "/" + e.excerpt;
  if (e.kind === "search" && e.search) {
    const { scope, term } = e.search;
    const spec = e.search.spec ?? { side: e.side, term, ...(scope ? { scope } : {}) };
    add("seen", key + "/" + fingerprint(e.search), [e.search, searchDomain(snapshot, spec)]);
    return;
  }
  add("seen", key, [path ? snapshot.projectedFile(path) : snapshot.id, e.excerpt]);
  if (["search", "graph", "diff", "comparison"].includes(e.kind))
    add("seen", key + "/domain", [ctx.project.base.snapshot.id, ctx.project.head.snapshot.id]);
}
// A previous diff names a sealed run. A later replay must compare against that same run.
function comparison(ctx: Inputs, q: Consultation) {
  if (!q.history) return null;
  const archive = ctx.comparisons?.get(q.history.run) ?? ctx.previous;
  return archive?.manifest === q.history.manifest ? archive : null;
}
const observedDomain = Effect.fnUntraced(function* (ctx: Inputs, q: Consultation) {
  if (q.kind !== "diff" || !q.diff || !q.path || q.outcome === "gap") return domain(ctx, q);
  const previous = q.diff.from === "previous";

  const archive = comparison(ctx, q);
  if (previous && !archive) return domain(ctx, q);
  const job = { project: ctx.project, previous: archive };
  const current = yield* changes(job, previous, q.path).pipe(Effect.option);
  if (current._tag === "Some" && "dependency" in current.value) {
    const proof = current.value.dependency.diff;
    if (proof) return proof;
  }
  return domain(ctx, q);
});
export const seen = Effect.fnUntraced(function* (add: Add, ctx: Inputs, refs: Observations) {
  for (const e of refs.evidence) if (e.kind !== "probe" && !e.consultation) legacy(add, ctx, e);
  for (const q of refs.consultations) {
    const key = [q.side, q.kind, q.path ?? q.search?.scope ?? "domain", q.id].join("/");
    add("seen", key, [q, yield* observedDomain(ctx, q)]);
  }
  for (const worker of refs.workers) add("effort", "worker/" + worker.conversation, worker.effort);
  if (refs.deliveries.length) add("delivery", "model text", refs.deliveries);
});

export const historyInputs = Effect.fnUntraced(function* (
  refs: Observations,
  store?: Pick<RunStoreShape, "read">,
) {
  const runs = new Map<string, import("./history.ts").Archive>();
  for (const q of refs.consultations) {
    if (!q.history) continue;
    if (!store) return null;
    const archive = runs.get(q.history.run) ?? (yield* store.read(q.history.run));
    if (archive.missing.length || archive.manifest !== q.history.manifest) return null;
    runs.set(q.history.run, archive);
  }
  return runs;
});
