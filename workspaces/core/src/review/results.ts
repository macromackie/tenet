import { Effect, Schema as S } from "effect";
import { Digest, fingerprint, hashBytes, type Json } from "../snapshot/index.ts";
import {
  bytes,
  decode,
  parse,
  problem,
  consultationId,
  type Consultation,
  type Claim,
} from "../check/index.ts";
import { type Call, submit } from "./document.ts";
import { op } from "./citations.ts";
import { redact } from "./errors.ts";
import { Range, cut, portion, numbered, coverage } from "./ranges.ts";
import { envelope, page, type ReadResult } from "./protocol.ts";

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
const Manifest = S.Struct({
  format: S.Literal("tenet.result/1"),
  size: S.Natural,
  chunks: S.Array(Digest),
});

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
export const save = Effect.fnUntraced(function* (c: Call, result: LogicalResult) {
  const data = bytes(result);
  const chunks: Digest[] = [];
  for (let i = 0; i < data.length; i += 65536)
    chunks.push(yield* c.job.store.put(data.subarray(i, i + 65536)));
  const manifest = { format: "tenet.result/1", size: data.length, chunks };
  return yield* c.job.store.put(bytes(manifest));
});
function domain(query: Query) {
  return fingerprint([
    query.kind,
    query.side,
    query.diff ?? query.search ?? query.path ?? null,
    query.source,
  ]);
}
export const retain = Effect.fn("tenet.review.consult")(function* (
  c: Call,
  query: Query,
  result: LogicalResult,
  parent?: Parent,
) {
  const { request, claims, ...details } = query;
  if (c.context.abortSignal?.aborted || c.api.now() >= c.job.lease.deadlineMs)
    return yield* problem("Inactive review");
  const serialized = JSON.stringify(result);
  if (redact(serialized) !== serialized) return yield* problem("Sensitive result withheld");
  const body: Omit<Consultation, "id"> = {
    ...identity(c, parent),
    ...details,
    nestedTask: parent ? c.api.taskId : null,
    innerCall: parent ? c.api.callId : null,
    claims: claims.map(({ id, attempt }) => ({ claim: id, attempt })),
    cursor: S.is(S.Struct({ cursor: S.Natural }))(request) ? request.cursor : 0,
    request: fingerprint(request),
    domain: domain(query),
    artifact: yield* save(c, result),
    outcome: outcome(result),
  };
  const consultation = { ...body, id: consultationId(body) };
  const command = { kind: "consult" as const, consultation };
  const saved = yield* submit(c, op({ c, command, request: command }));
  if (!saved.reply.ok) return yield* problem("Rejected consultation");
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
const verified = Effect.fnUntraced(function* (c: Call, digest: Digest) {
  const data = yield* c.job.store.get(digest);
  if (hashBytes(data) !== digest) return yield* problem("Damaged result");
  return data;
});
export const load = Effect.fnUntraced(function* (c: Call, q: Consultation) {
  const { id, ...body } = q;
  if (consultationId(body) !== id || !permitted(c, q))
    return yield* problem("Foreign or stale result");
  const manifest = yield* parse(Manifest, yield* verified(c, q.artifact));
  const chunks = yield* Effect.forEach(manifest.chunks, (d) => verified(c, d), { concurrency: 4 });
  const data = Buffer.concat(chunks);
  if (data.length !== manifest.size) return yield* problem("Incomplete result");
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
  return q.claims.every((p) =>
    c.doc.claims.some((x) => x.id === p.claim && x.attempt === p.attempt),
  );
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
  limit: number,
): Preview | undefined {
  if (!Array.isArray(data.items)) return;
  const { items, next, gaps } = page(data.items, at, 50, limit);
  if (gaps.length) return;
  return { data: { ...data, items }, next, pieces: [], size };
}
function paged(q: Consultation, options: Options, limit: number) {
  if (options.search) return;
  if (q.receipts) return Math.min(limit, 10000);
  return q.kind === "subjects" ? limit : undefined;
}
function generic(q: Consultation, value: LogicalResult, at: number, options: Options): Preview {
  const { data } = value;
  const limit = options.limit ?? 12000;
  const encoded = bytes(data);
  const size = encoded.length;
  const pageLimit = paged(q, options, limit);
  if (pageLimit) {
    const batch = rows(data, at, size, pageLimit);
    if (batch) return batch;
  }
  if (!options.search && !at && size <= limit) return { data, pieces: [], next: null, size };
  const text = filtered(new TextDecoder().decode(encoded), data, options.search);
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
  options: Pick<typeof ReadResult.Type, "limit" | "search"> = {},
) {
  for (let limit = options.limit ?? 12000; limit > 0; limit = Math.floor(limit / 2)) {
    const page = render(q, value, at, { ...options, limit });
    if (page.data.next === at) return;
    // Reserve space for the longest task ID before creating any evidence objects.
    const refs = ids.length ? ids : page.pieces.map(() => "E0" + "9".repeat(20));
    if (Buffer.byteLength(envelope(page.data, refs)) <= 16384) return page;
  }
  return;
}
