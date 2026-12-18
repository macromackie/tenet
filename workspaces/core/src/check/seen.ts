import { Effect, Schema as S } from "effect";
import { fingerprint, type Json } from "../snapshot/index.ts";
import type { Inputs } from "./dependencies.ts";
import { Evidence } from "./evidence.ts";
import { Consultation, Delivery } from "./consultations.ts";
import { changes } from "./diff.ts";
import { searchDomain, searchProof, searchVersion } from "./search.ts";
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
  const local = doc.evidence.filter((e) => e.claim === c.id && !e.origin);
  const cited = new Set(local.map((e) => e.consultation));
  for (const e of local) if (e.conversation) conversations.add(e.conversation);
  if (doc.decisions.some((d) => d.part.claim === c.id)) conversations.add(1);
  const queries = doc.consultations ?? [];
  const selected = queries.filter((q) => {
    if (cited.has(q.id)) return true;
    if (q.kind === "delegate") return false;
    if (q.claims.length) return q.claims.some((p) => p.claim === c.id);
    if (q.conversation === 1 && q.kind === "probe") return false;
    return conversations.has(q.conversation);
  });
  // A script can select one excerpt using another nested query's result.
  const parents = new Set(selected.filter((q) => q.nestedTask !== null).map(parentKey));
  const ids = new Set(selected.map((q) => q.id));
  const consultations = queries.filter(
    (q) => ids.has(q.id) || (q.nestedTask !== null && parents.has(parentKey(q))),
  );
  for (const q of consultations) ids.add(q.id);
  return {
    workers: doc.batches
      .filter((b) => conversations.has(b.conversation))
      .map(({ conversation, effort }) => ({ conversation, effort })),
    evidence: doc.evidence.filter(
      (e) =>
        e.claim === c.id ||
        (!e.consultation &&
          !e.origin &&
          !!e.conversation &&
          conversations.has(e.conversation) &&
          e.kind !== "probe"),
    ),
    consultations,
    deliveries: (doc.deliveries ?? []).filter((d) => d.consultations.some((id) => ids.has(id))),
  };
}
function parentKey(q: Consultation) {
  return JSON.stringify([q.conversation, q.task, q.call]);
}
function domain(ctx: Inputs, q: Consultation) {
  const view = ctx.project[q.side].snapshot;
  if (q.search) return [searchVersion, searchDomain(view, q.search)];
  if (["graph", "diff", "history"].includes(q.kind))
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
const graphOps = ["imports", "reverse", "closure", "source", "metrics", "facts"] as const;
type QueryInput = { ctx: Inputs; q: Consultation };

// Graph consultations retain the request digest only. Require an exact match to a
// bounded set of path queries before replaying one against the current graph.
function graphRequest({ ctx, q }: QueryInput) {
  const [part] = q.claims;
  if (!part || q.claims.length !== 1) return;
  const index = ctx.plan.claims.findIndex((c) => c.id === part.claim);
  const rule = ctx.plan.claims[index];
  if (!rule || rule.binding.kind !== "semantic") return;
  const paths = ctx.plan.paths.find((set) => set.id === rule.governed)?.paths ?? [];
  return matchRequest({ q, paths, handles: ["C" + (index + 1), part.claim] });
}
function matchRequest({
  q,
  paths,
  handles,
}: {
  q: Consultation;
  paths: readonly string[];
  handles: string[];
}) {
  for (const input of paths.slice(0, 16)) {
    for (const op of graphOps) {
      for (const claim of handles) {
        const request = { kind: "graph", claim, op, input };
        if (
          fingerprint(request) === q.request ||
          fingerprint({ ...request, side: q.side }) === q.request
        )
          return { op, input };
      }
    }
  }
  return;
}

const graphProof = Effect.fnUntraced(function* (args: QueryInput) {
  const request = graphRequest(args);
  if (!request) return null;
  const { ctx, q } = args;
  const { graph, snapshot } = ctx.project[q.side];
  const { op, input } = request;
  if (op === "closure") {
    const { value, gaps } = yield* graph.closure([input]);
    if (gaps.length || value.widened !== "none") return null;
    return fingerprint([request, value]);
  }
  const result = yield* graph[op](input);
  if (result.gaps.length || result.issues.length) return null;
  return fingerprint([request, snapshot.projectedFile(input), result.value]);
});

function scopedSearch({ ctx, q }: QueryInput) {
  const spec = q.search;
  if (!spec || spec.mode === "glob" || q.nestedTask !== null || ctx.plan.scope === "all")
    return false;
  if (spec.scope) return true;
  return !!spec.glob && !spec.glob.startsWith("!") && /[\p{L}\p{N}]/u.test(spec.glob);
}

const observedDomain = Effect.fnUntraced(function* ({ ctx, q }: QueryInput) {
  if (q.outcome === "gap") return domain(ctx, q);
  if (q.kind === "history" && q.history && q.claims.length) return q.history;
  if (q.kind === "graph") {
    const proof = yield* graphProof({ ctx, q }).pipe(Effect.catch(() => Effect.succeed(null)));
    return proof ?? domain(ctx, q);
  }
  if (q.search && scopedSearch({ ctx, q })) {
    const proof = yield* searchProof({ snapshot: ctx.project[q.side].snapshot, spec: q.search });
    return proof ?? domain(ctx, q);
  }
  return yield* diffDomain({ ctx, q });
});
const diffDomain = Effect.fnUntraced(function* ({ ctx, q }: QueryInput) {
  if (q.kind !== "diff" || !q.diff || !q.path) return domain(ctx, q);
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
    add("seen", key, [q, yield* observedDomain({ ctx, q })]);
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
    if (
      archive.missing.length ||
      archive.manifest !== q.history.manifest ||
      archive.seal.run !== q.history.run
    )
      return null;
    runs.set(q.history.run, archive);
  }
  return runs;
});
