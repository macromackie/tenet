import { Effect, Schema as S } from "effect";
import { fingerprint, type Json } from "../snapshot/index.ts";
import type { Inputs } from "./dependencies.ts";
import { Evidence } from "./evidence.ts";
import { Consultation, Delivery } from "./consultations.ts";
import { searchDomain, searchVersion } from "./search.ts";
import type { Claim, ChecklistDoc } from "./types.ts";
import type { RunStoreShape } from "./ports.ts";

export const Observations = S.Struct({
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
    (q) => conversations.has(q.conversation) || q.claims.some((p) => p.claim === c.id),
  );
  const ids = new Set(consultations.map((q) => q.id));
  return {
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
export function seen(add: Add, ctx: Inputs, refs: Observations) {
  for (const e of refs.evidence) if (e.kind !== "probe" && !e.consultation) legacy(add, ctx, e);
  for (const q of refs.consultations) {
    const key = [q.side, q.kind, q.path ?? q.search?.scope ?? "domain", q.id].join("/");
    add("seen", key, [q, domain(ctx, q)]);
  }
  if (refs.deliveries.length) add("delivery", "model text", refs.deliveries);
}

export const validHistory = Effect.fnUntraced(function* (
  refs: Observations,
  store?: Pick<RunStoreShape, "read">,
) {
  for (const q of refs.consultations) {
    if (!q.history) continue;
    if (!store) return false;
    const archive = yield* Effect.scoped(store.read(q.history.run));
    if (archive.missing.length || archive.manifest !== q.history.manifest) return false;
  }
  return true;
});
