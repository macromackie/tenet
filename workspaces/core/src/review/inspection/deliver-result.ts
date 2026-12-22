import { Effect, Schema as S } from "effect";
import { decode, problem } from "../../check/index.ts";
import type { Claim, Consultation, Delivery, Evidence } from "../../check/index.ts";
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

const store = (c: Call, text: string) => c.job.store.put(new TextEncoder().encode(text));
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
const excerpts = Effect.fnUntraced(function* (c: Call, pieces: Piece[], complete: boolean) {
  const evidence: Evidence[] = [];
  for (const p of pieces) {
    const { source, location, text } = p.range;
    const q = p.consultation;
    const claim = c.doc.claims.find((x) => x.id === q.claims[0]?.claim);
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
      excerpt: yield* store(c, text),
      truncated: p.coverage.end < p.coverage.total,
      range: p.coverage,
      ...(search ? { search } : {}),
    });
  }
  return evidence;
});

export type Page = ReturnType<typeof render>;
type PageOptions = { refs?: readonly string[]; consultations?: readonly Consultation[] };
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
  { refs = [], ...additions }: PageOptions = {},
) {
  const { data, pieces } = page;
  const evidence = yield* excerpts(c, pieces, data.complete);
  const ids = referencesForPage(q, data, refs, evidence);
  const { output, text } = yield* checked(data, ids, c);
  const delivery: Delivery = {
    ...identity(c),
    consultations: (additions.consultations ?? [q]).map((item) => item.id),
    text: yield* store(c, text),
    refs: ids,
    producer,
    request: fingerprint(request),
    handle: data.handle ?? null,
    cursor: data.cursor ?? null,
  };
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
    const claim = c.doc.claims.find((x) => x.id === part.claim);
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
export const publish = Effect.fnUntraced(function* (
  c: Call,
  query: Query,
  value: LogicalResult,
  at = 0,
) {
  const q = yield* prepareConsultation(c, query, value);
  const ids = pointers(q, value);
  const page = fit(q, value, at, ids);
  if (!page) return yield* problem("Invalid or stalled page");
  return yield* commit(c, q, page, query.request, q.kind, { refs: ids, consultations: [q] });
});
export const readToolResult = Effect.fn("tenet.review.readResult")(function* (
  c: Call,
  raw: unknown,
) {
  const input = yield* decode(ReadResult, raw);
  const q = c.doc.consultations?.find((q) => !q.nestedTask && handle(q) === input.handle);
  if (
    !q ||
    !c.doc.deliveries?.some(
      (d) =>
        d.handle === input.handle &&
        d.consultations.includes(q.id) &&
        (!input.cursor || d.cursor === input.cursor),
    )
  )
    return yield* problem("Unknown result handle");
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
