import { claimById } from "../journal/checklist-index.ts";
import { Effect, Schema as S } from "effect";
import { fingerprint, type Json } from "../../snapshot/index.ts";
import { bytes, decode, parse, problem, consultationId } from "../../check/index.ts";
import type { Consultation, Claim } from "../../check/index.ts";
import { submit } from "../journal/pi-document.ts";
import { op } from "./citations.ts";
import { loadResult, objectBatch, type ObjectBatch } from "./artifacts.ts";
import { redact } from "../journal/review-errors.ts";
import { Range, cut, portion, numbered, coverage } from "../journal/ranges.ts";
import { deliveryLimit, envelope, page, type Call, type ReadResult } from "../journal/protocol.ts";

export type Query = Pick<
  Consultation,
  "kind" | "side" | "source" | "diff" | "search" | "path" | "receipt" | "receipts" | "history"
> & {
  claims: readonly Claim[];
  request: Json;
};
export const LogicalResult = S.Struct({
  data: S.JsonObject,
  ranges: S.Array(Range),
  gaps: S.Array(S.String),
});
export type LogicalResult = typeof LogicalResult.Type;
export type Parent = { taskId: number; callId: string };

export function identity({ doc, api, batch }: Call, parent?: Parent) {
  return {
    run: doc.run,
    plan: doc.plan,
    conversation: api.conversationId,
    assignment: batch?.id ?? null,
    owner: batch?.task ?? api.taskId,
    task: parent?.taskId ?? api.taskId,
    call: parent?.callId ?? api.callId,
  };
}
export function handle(q: Consultation) {
  return "T" + q.id.slice(3);
}
function domain(query: Query) {
  const input = query.diff ?? query.search ?? query.path ?? null;
  return fingerprint([query.kind, query.side, input, query.source]);
}
// A checked data object can be shared by the artifact writer and every page fit.
const checked = new WeakMap<LogicalResult["data"], Uint8Array>();
function freeze(value: Json) {
  if (!value || typeof value !== "object") return;
  for (const child of Object.values(value)) freeze(child);
  Object.freeze(value);
}
function artifact(result: LogicalResult) {
  const data = checked.get(result.data);
  const { gaps, ranges } = result;
  const serialized = JSON.stringify(data ? { gaps, ranges } : result);
  if (redact(serialized) !== serialized) return;
  if (!data) return bytes(result);
  // Canonical key order puts data first. Keep its exact byte span for paging.
  const rest = bytes({ gaps, ranges });
  return Buffer.concat([Buffer.from('{"data":'), data, Buffer.from(","), rest.subarray(1)]);
}
export const prepareConsultation = Effect.fnUntraced(function* (
  objects: ObjectBatch,
  c: Call,
  query: Query,
  result: LogicalResult,
  parent?: Parent,
) {
  const { request, claims, ...details } = query;
  if (c.context.abortSignal?.aborted || c.api.now() >= c.job.lease.deadlineMs)
    return yield* problem("Inactive review");
  const encoded = artifact(result);
  if (!encoded) return yield* problem("Sensitive result withheld");
  const body: Omit<Consultation, "id"> = {
    ...identity(c, parent),
    ...details,
    nestedTask: parent ? c.api.taskId : null,
    innerCall: parent ? c.api.callId : null,
    claims: claims.map(({ id, attempt }) => ({ claim: id, attempt })),
    cursor: S.is(S.Struct({ cursor: S.Natural }))(request) ? request.cursor : 0,
    request: fingerprint(request),
    domain: domain(query),
    artifact: objects.result(encoded),
    outcome: outcome(result),
  };
  return { ...body, id: consultationId(body) };
});
export const retain = Effect.fn("tenet.review.consult")(function* (
  c: Call,
  query: Query,
  result: LogicalResult,
  parent?: Parent,
) {
  const objects = objectBatch();
  const consultation = yield* prepareConsultation(objects, c, query, result, parent);
  yield* objects.flush(c.job.store);
  const command = { kind: "consult" as const, consultation };
  const saved = yield* submit(c, op({ c, command, request: command }));
  if (!saved.reply.ok)
    return yield* problem(saved.reply.errors.join(", ") || "Rejected consultation");
  c.doc = saved.doc;
  return consultation;
});
function outcome(result: LogicalResult) {
  if (result.gaps.length) return "gap" as const;
  const items = result.data.items;
  return !result.ranges.length && Array.isArray(items) && !items.length
    ? ("empty" as const)
    : ("complete" as const);
}
export const load = Effect.fnUntraced(function* (c: Call, q: Consultation) {
  const { id, ...body } = q;
  if (consultationId(body) !== id || !permitted(c, q))
    return yield* problem("Foreign or stale result");
  const data = yield* loadResult(c.job.store, q.artifact);
  return yield* parse(LogicalResult, data);
});
function permitted(c: Call, q: Consultation) {
  if (
    q.run !== c.doc.run ||
    q.plan !== c.doc.plan ||
    q.conversation !== c.api.conversationId ||
    q.assignment !== (c.batch?.id ?? null)
  )
    return false;
  if (c.batch && c.batch.task !== q.owner) return false;
  return q.claims.every((p) => claimById(c.doc, p.claim)?.attempt === p.attempt);
}

export type Piece = {
  range: Range;
  coverage: ReturnType<typeof coverage>;
  consultation: Consultation;
};
type Preview = {
  data: typeof S.JsonObject.Type;
  pieces: Piece[];
  next: number | null;
  size: number;
};
type Options = Pick<typeof ReadResult.Type, "limit" | "search">;
function cursor(q: Consultation, offset: number, search?: string) {
  return String(offset) + "." + fingerprint(["cursor/1", q.id, search ?? null, offset]).slice(3);
}
export function resume(q: Consultation, input: typeof ReadResult.Type) {
  if (!input.cursor) return 0;
  const at = Number(input.cursor.split(".")[0]);
  if (!Number.isSafeInteger(at) || at < 1 || input.cursor !== cursor(q, at, input.search))
    return -1;
  return at;
}
function filtered(raw: string, data: LogicalResult["data"], search?: string) {
  if (!search) return raw;
  const items = data.items ?? data.reports;
  if (!Array.isArray(items)) return raw.includes(search) ? raw : "";
  return items
    .map((item) => JSON.stringify(item))
    .filter((line) => line.includes(search))
    .join("\n");
}
function rows(
  data: LogicalResult["data"],
  at: number,
  size: number,
  limit: number | undefined,
): Preview | undefined {
  if (!limit || !Array.isArray(data.items)) return;
  const { items, next, gaps } = page(data.items, at, 50, limit);
  if (gaps.length) return;
  return { data: { ...data, items }, next, pieces: [], size };
}
function paged(q: Consultation, options: Options, limit: number) {
  if (options.search) return;
  if (q.receipts) return Math.min(limit, 10000);
  return q.kind === "subjects" ? limit : undefined;
}
function pageText(encoded: Uint8Array, at: number, limit: number, search?: string) {
  // Leave room for a complete UTF-8 scalar beyond the first cut.
  const prefix = at || search ? encoded : encoded.subarray(0, limit + 4);
  return new TextDecoder().decode(prefix);
}
function generic(q: Consultation, value: LogicalResult, at: number, options: Options): Preview {
  const { data } = value;
  const limit = options.limit ?? 12000;
  const encoded = checked.get(data) ?? bytes(data);
  const size = encoded.length;
  const batch = rows(data, at, size, paged(q, options, limit));
  if (batch) return batch;
  if (!options.search && !at && size <= limit) return { data, pieces: [], next: null, size };
  const text = filtered(pageText(encoded, at, limit, options.search), data, options.search);
  const end = cut(text, at, limit);
  const next = end < text.length ? end : null;
  const info = q.kind === "probe" ? { receipt: q.receipt ?? null } : {};
  return { data: { ...info, text: text.slice(at, end), format: "json" }, pieces: [], next, size };
}
function selected(ranges: readonly Range[], search?: string) {
  if (!search) return ranges;
  const result: Range[] = [];
  for (const r of ranges) {
    let at = 0;
    for (const line of r.text.split("\n")) {
      const piece = line.includes(search) && portion(r, at, at + line.length);
      if (piece) result.push(piece);
      at += line.length + 1;
    }
  }
  return result;
}
function fragment(q: Consultation, range: Range, start: number, limit: number) {
  const end = cut(range.text, start, limit, range.location);
  const part = portion(range, start, end);
  if (!part) return;
  const piece = { range: part, coverage: coverage(range, start, end), consultation: q };
  return { piece, data: { location: part.location, text: numbered(part) } };
}
function boundaryReached(piece: Piece, range: Range, budget: number, count: number) {
  return piece.coverage.end < range.text.length || budget < 256 || count >= 16;
}
function viewItems(q: Consultation, ranges: readonly Range[]) {
  return q.kind === "search" || ranges.length !== 1;
}
function preview(q: Consultation, value: LogicalResult, at: number, options: Options): Preview {
  if (!value.ranges.length) return generic(q, value, at, options);
  const ranges = selected(value.ranges, options.search);
  const pieces: Piece[] = [];
  const items = [];
  let budget = options.limit ?? 12000,
    offset = 0,
    next = at;
  const size = value.ranges.reduce((n, r) => n + Buffer.byteLength(r.text), 0);
  for (const range of ranges) {
    const start = Math.max(0, at - offset);
    offset += range.text.length;
    if (start >= range.text.length) continue;
    const part = fragment(q, range, start, budget);
    if (!part) break;
    const { piece, data } = part;
    const item = range.match ? { ...data, match: range.match } : data;
    items.push(item);
    pieces.push(piece);
    next += piece.range.text.length;
    budget -= Buffer.byteLength(JSON.stringify(item)) + 1;
    if (boundaryReached(piece, range, budget, pieces.length)) break;
  }
  const total = ranges.reduce((n, r) => n + r.text.length, 0);
  const body = viewItems(q, ranges) ? { items } : items[0];
  return { data: { ...value.data, ...body }, pieces, next: next < total ? next : null, size };
}
export function render(q: Consultation, value: LogicalResult, at: number, options: Options = {}) {
  const page = preview(q, value, at, options);
  const { next, size } = page;
  const spill = at > 0 || next !== null || !!options.search;
  const gaps = value.gaps.slice(0, 6).map((s) => s.slice(0, 180));
  const complete =
    next === null && !gaps.length && !options.search && !at && value.data.complete !== false;
  const pointer = spill
    ? { handle: handle(q), size, cursor: next === null ? null : cursor(q, next, options.search) }
    : {};
  const data = { ...page.data, ...pointer, next, gaps, complete, truncated: next !== null };
  return { data, pieces: page.pieces };
}

export const logical = Effect.fnUntraced(function* (
  data: object,
  gaps: readonly string[] = [],
  ranges: readonly Range[] = [],
) {
  const raw = JSON.stringify(data);
  const safe = redact(raw);
  const fields = yield* decode(S.fromJsonString(S.JsonObject), safe);
  if (!ranges.length && raw.length > 12000 && (raw === safe || redact(safe) === safe)) {
    freeze(fields);
    checked.set(fields, bytes(fields));
  }
  return {
    data: fields,
    ranges,
    gaps: raw === safe ? gaps : [...gaps, "Sensitive fields withheld"],
  };
});

export function fit(
  q: Consultation,
  value: LogicalResult,
  at: number,
  ids: readonly string[],
  options: Options = {},
) {
  for (let limit = options.limit ?? 12000; limit > 0; limit = Math.floor(limit / 2)) {
    const page = render(q, value, at, { ...options, limit });
    if (page.data.next === at) return;
    // Reserve space for the longest task ID before creating any evidence objects.
    const refs = ids.length ? ids : page.pieces.map(() => "E0" + "9".repeat(20));
    if (Buffer.byteLength(envelope(page.data, refs)) <= deliveryLimit) return page;
  }
  return;
}
