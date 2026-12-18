import { Effect, Schema as S } from "effect";
import {
  bytes,
  decode,
  problem,
  type Consultation,
  type Delivery,
  type Evidence,
} from "../check/index.ts";
import { fingerprint, type Json } from "../snapshot/index.ts";
import { type Call, submit } from "./document.ts";
import { op } from "./citations.ts";
import { redact } from "./errors.ts";
import { ReadResult, result, envelope } from "./protocol.ts";
import { boundary, numbered, portion, coverage } from "./ranges.ts";
import {
  fit,
  handle,
  identity,
  load,
  logical,
  render,
  resume,
  retain,
  type Query,
  type Piece,
  type Parent,
  type LogicalResult,
} from "./results.ts";

const store = (c: Call, text: string) => c.job.store.put(new TextEncoder().encode(text));
function base(c: Call, q: Consultation, claim: import("../check/index.ts").Claim, index: number) {
  return {
    id: "E0" + c.api.taskId + String(index).padStart(4, "0"),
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
  if (!spec || !match) return;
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

type Page = ReturnType<typeof render>;
const commit = Effect.fnUntraced(function* (
  c: Call,
  q: Consultation,
  page: Page,
  request: Json,
  producer: string,
  refs: readonly string[] = [],
) {
  const { data, pieces } = page;
  const evidence = yield* excerpts(c, pieces, data.complete);
  const ids = q.receipts ? batchRefs(data) : refs.length ? refs : evidence.map((e) => e.id);
  const { output, text } = yield* checked(data, ids, c);
  const delivery: Delivery = {
    ...identity(c),
    consultations: [q.id],
    text: yield* store(c, text),
    refs: ids,
    producer,
    request: fingerprint(request),
    handle: data.handle ?? null,
    cursor: data.cursor ?? null,
  };
  if (q.kind === "probe") appendReceipts(c, q, delivery, evidence, !data.complete);
  const command = { kind: "observe" as const, evidence, delivery };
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
  const q = yield* retain(c, query, value);
  const ids = pointers(q, value);
  const page = fit(q, value, at, ids);
  if (!page) return yield* problem("Invalid or stalled page");
  return yield* commit(c, q, page, query.request, q.kind, ids);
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
  return yield* commit(c, q, page, input, "read_tool_result", ids);
});
export const deliverDelegate = Effect.fn("tenet.review.delegateResult")(function* (
  c: Call,
  summary: object,
) {
  const value = yield* logical(summary);
  const batch = c.doc.batches.find((b) => b.id === value.data.batch);
  const claims = c.doc.claims.filter((x) => batch?.parts.some((p) => p.claim === x.id));
  const source = fingerprint(value.data);
  return yield* publish(
    c,
    { claims, kind: "delegate", side: "head", source, request: { source } },
    value,
  );
});

function candidates(q: Consultation, value: LogicalResult, at: number) {
  const page = render(q, value, at);
  const texts = page.pieces.map((p) => p.range.text);
  if (!texts.length && (q.kind === "graph" || q.search?.mode === "glob"))
    texts.push(new TextDecoder().decode(bytes(page.data)));
  const items = texts.map((text, i) => ({ id: fingerprint([q.id, at, i]), text }));
  return { items, complete: page.data.complete };
}
export const consult = Effect.fn("tenet.review.nested")(function* (
  c: Call,
  query: Query,
  result: LogicalResult,
  parent: Parent,
) {
  if (c.batch?.role !== "reviewer" || !["file", "graph", "search"].includes(query.kind))
    return yield* problem("Forbidden nested operation");
  const q = yield* retain(c, query, result, parent);
  return candidates(q, result, q.cursor ?? 0);
});
const Selection = S.Struct({
  key: S.NonEmptyString,
  id: S.NonEmptyString,
  start: S.Natural,
  end: S.Natural,
  nestedTask: S.Natural,
  text: S.NonEmptyString,
});
type Selection = typeof Selection.Type;
export const deliver = Effect.fn("tenet.review.select")(function* ({
  call: c,
  selection,
}: {
  call: Call;
  selection: Selection;
}) {
  const input = yield* decode(Selection, selection);
  const q = nested(c, input);
  if (!q || c.batch?.role !== "reviewer") return yield* problem("Missing consultation");
  const value = yield* load(c, q);
  const at = q.cursor ?? 0;
  const { items } = candidates(q, value, at);
  const index = items.findIndex((x) => x.id === input.id);
  const page = render(q, value, at);
  const piece = page.pieces[index];
  if (!piece) return yield* information(c, q, page, items[index]?.text, input);
  const part = portion(piece.range, input.start, input.end);
  if (!part || part.text !== input.text || redact(part.text) !== part.text)
    return yield* problem("Divergent selection");
  const chosen = { range: part, consultation: q, coverage: coverage(part, 0, part.text.length) };
  const data = {
    text: numbered(part),
    location: part.location,
    complete: page.data.complete,
    truncated: false,
    next: null,
    gaps: page.data.gaps,
  };
  return yield* commit(c, q, { data, pieces: [chosen] }, input, "codemode");
});

const information = Effect.fnUntraced(function* (
  c: Call,
  q: Consultation,
  page: Page,
  raw: string | undefined,
  input: Selection,
) {
  if (
    !raw ||
    !boundary(raw, input.start) ||
    !boundary(raw, input.end) ||
    raw.slice(input.start, input.end) !== input.text
  )
    return yield* problem("Divergent selection");
  const data = {
    text: raw.slice(input.start, input.end),
    complete: page.data.complete,
    gaps: page.data.gaps,
    truncated: false,
    next: null,
  };
  return yield* commit(c, q, { data, pieces: [] }, input, "codemode");
});

function nested(c: Call, input: Selection) {
  return c.doc.consultations?.find(
    (x) =>
      x.task === c.api.taskId &&
      x.call === c.api.callId &&
      x.nestedTask === input.nestedTask &&
      x.innerCall === c.api.callId + "/" + input.key,
  );
}
