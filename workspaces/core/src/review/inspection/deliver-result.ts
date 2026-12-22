import { claimById, consultationByKey, deliveryByKey } from "../journal/checklist-index.ts";
import { Effect, Schema as S } from "effect";
import { decode, problem } from "../../check/index.ts";
import type { Claim, Consultation, Delivery, Evidence } from "../../check/index.ts";
import { objectBatch, type ObjectBatch } from "./artifacts.ts";
import { fingerprint, type Json } from "../../snapshot/index.ts";
import { submit } from "../journal/pi-document.ts";
import { op } from "./citations.ts";
import { ReadResult, result, envelope, type Call } from "../journal/protocol.ts";
import {
  fit,
  handle,
  identity,
  load,
  logical,
  prepareConsultation,
  render,
  resume,
  type Query,
  type Piece,
  type LogicalResult,
} from "./results.ts";

export function evidenceId(c: Call, index: number) {
  return "E0" + c.api.taskId + String(index).padStart(4, "0");
}
function base(c: Call, q: Consultation, claim: Claim, index: number) {
  return {
    id: evidenceId(c, index),
    claim: claim.id,
    cell: claim.cell,
    attempt: claim.attempt,
    side: q.side,
    conversation: c.api.conversationId,
    task: c.batch?.task ?? c.api.taskId,
    call: c.api.callId,
    origin: null,
    consultation: q.id,
  };
}
function matchInfo(q: Consultation, p: Piece) {
  const spec = q.search;
  const match = p.range.match;
  if (!spec?.term || !match) return;
  if (match.line === match.endLine && match.column === match.endColumn) return;
  return { term: spec.term, scope: spec.scope ?? null, matches: [match.path], match, spec };
}
function citable(kind: string): kind is "file" | "policy" | "search" {
  return ["file", "policy", "search"].includes(kind);
}
function excerpts(c: Call, pieces: Piece[], complete: boolean, objects: ObjectBatch) {
  const evidence: Evidence[] = [];
  for (const p of pieces) {
    const { source, location, text } = p.range;
    const q = p.consultation;
    const claim = claimById(c.doc, q.claims[0]?.claim);
    if (!claim || !text.trim()) continue;
    const search = matchInfo(q, p);
    if (q.search && (!search || !complete)) continue;
    const kind = q.kind;
    if (!citable(kind)) continue;
    evidence.push({
      ...base(c, q, claim, evidence.length),
      source,
      location,
      kind,
      receipt: null,
      excerpt: objects.text(text),
      truncated: p.coverage.end < p.coverage.total,
      range: p.coverage,
      ...(search ? { search } : {}),
    });
  }
  return evidence;
}

export type Page = ReturnType<typeof render>;
type PageOptions = {
  objects?: ObjectBatch;
  refs?: readonly string[];
  consultations?: readonly Consultation[];
};
function referencesForPage(
  consultation: Consultation,
  data: Page["data"],
  refs: readonly string[],
  evidence: readonly Evidence[],
) {
  if (consultation.receipts) return batchRefs(data);
  if (refs.length) return refs;
  return evidence.map((item) => item.id);
}

export const commit = Effect.fnUntraced(function* (
  c: Call,
  q: Consultation,
  page: Page,
  request: Json,
  producer: string,
  { objects = objectBatch(), refs = [], ...additions }: PageOptions = {},
) {
  const { data, pieces } = page;
  const evidence = excerpts(c, pieces, data.complete, objects);
  const ids = referencesForPage(q, data, refs, evidence);
  const { output, text } = yield* checked(data, ids, c);
  const delivery: Delivery = {
    ...identity(c),
    consultations: (additions.consultations ?? [q]).map((item) => item.id),
    text: objects.text(text),
    refs: ids,
    producer,
    request: fingerprint(request),
    handle: data.handle ?? null,
    cursor: data.cursor ?? null,
  };
  yield* objects.flush(c.job.store);
  if (q.kind === "probe") appendReceipts(c, q, delivery, evidence, !data.complete);
  const command = { kind: "observe" as const, ...additions, evidence, delivery };
  const saved = yield* submit(c, op({ c, command, request: command }));
  if (!saved.reply.ok) return yield* problem(saved.reply.errors.join(", "));
  c.doc = saved.doc;
  return output;
});
const checked = Effect.fnUntraced(function* (data: object, ids: readonly string[], c: Call) {
  const output = result(data, ids);
  const text = output.output?.find((b) => b.type === "text")?.text;
  const exact = envelope(data, ids);
  if (!text || text !== exact || c.context.abortSignal?.aborted)
    return yield* problem("Undeliverable page");
  return { output, text };
});
function appendReceipts(
  c: Call,
  q: Consultation,
  d: Delivery,
  refs: Evidence[],
  truncated: boolean,
) {
  if (!q.receipt) return;
  for (const part of q.claims) {
    const claim = claimById(c.doc, part.claim);
    if (!claim) continue;
    refs.push({
      ...base(c, q, claim, refs.length),
      kind: "probe",
      source: q.source,
      location: null,
      excerpt: d.text,
      receipt: q.receipt,
      truncated,
    });
  }
}

// Only link receipts on this delivered page, including when the batch spills.
function batchRefs(data: object) {
  const settled = S.Struct({ state: S.Literal("settled"), receipt: S.String });
  if (!("items" in data) || !Array.isArray(data.items)) return [];
  return data.items.flatMap((item) => (S.is(settled)(item) ? [item.receipt] : []));
}
function pointers(q: Consultation, value: LogicalResult) {
  if (q.receipt) return [q.receipt];
  if (q.kind !== "delegate") return [];
  const reports = value.data.reports;
  return S.is(S.Array(S.Struct({ id: S.NonEmptyString })))(reports) ? reports.map((r) => r.id) : [];
}
function delegatePage(q: Consultation, value: LogicalResult, ids: readonly string[]) {
  const fields = [
    "acceptableDecisions",
    "openProposals",
    "unfinished",
    "readyToFinish",
    "confirmed",
    "disputed",
    "pendingProbes",
    "moreActions",
    "version",
    "batches",
    "missing",
    "reportCount",
    "batch",
  ];
  const summary = Object.fromEntries(fields.map((key) => [key, value.data[key]]));
  let room = 15500 - Buffer.byteLength(envelope(summary, ids));
  if (room < 256) {
    for (const [key, value] of Object.entries(summary))
      if (Array.isArray(value)) summary[key] = value.slice(0, 64);
    summary.moreActions = true;
    summary.readyToFinish = false;
    room = 15500 - Buffer.byteLength(envelope(summary, ids));
  }
  if (room < 256) return;
  const page = fit(q, value, 0, ids, { limit: Math.min(room, 12000) });
  if (!page) return;
  return { ...page, data: { ...summary, ...page.data } };
}
export const publish = Effect.fnUntraced(function* (
  c: Call,
  query: Query,
  value: LogicalResult,
  at = 0,
) {
  const objects = objectBatch();
  const q = yield* prepareConsultation(objects, c, query, value);
  const ids = pointers(q, value);
  const page = q.kind === "delegate" && !at ? delegatePage(q, value, ids) : fit(q, value, at, ids);
  if (!page) return yield* problem("Invalid or stalled page");
  return yield* commit(c, q, page, query.request, q.kind, {
    objects,
    refs: ids,
    consultations: [q],
  });
});
function priorResult(c: Call, input: typeof ReadResult.Type) {
  const q = consultationByKey(c.doc, input.handle);
  if (!q || q.nestedTask || handle(q) !== input.handle) return;
  const key = input.cursor ? input.handle + "/" + input.cursor : input.handle;
  const delivery = deliveryByKey(c.doc, key);
  if (delivery?.handle !== input.handle || !delivery.consultations.includes(q.id)) return;
  if (input.cursor && delivery.cursor !== input.cursor) return;
  return q;
}
export const readToolResult = Effect.fn("tenet.review.readResult")(function* (
  c: Call,
  raw: unknown,
) {
  const input = yield* decode(ReadResult, raw);
  const q = priorResult(c, input);
  if (!q) return yield* problem("Unknown result handle");
  const offset = resume(q, input);
  if (offset < 0) return yield* problem("Invalid continuation");
  const value = yield* load(c, q);
  const ids = pointers(q, value);
  const page = fit(q, value, offset, ids, input);
  if (!page) return yield* problem("Increase the page limit");
  return yield* commit(c, q, page, input, "read_tool_result", { refs: ids });
});
export const deliverDelegate = Effect.fn("tenet.review.delegateResult")(function* (
  c: Call,
  summary: { batch: string; [key: string]: unknown },
) {
  const value = yield* logical(summary);
  const batch = c.doc.batches.find((b) => b.id === summary.batch);
  const claims = c.doc.claims.filter((x) => batch?.parts.some((p) => p.claim === x.id));
  const source = fingerprint(value.data);
  return yield* publish(
    c,
    { claims, kind: "delegate", side: "head", source, request: { source } },
    value,
  );
});
