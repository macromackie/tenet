import { ToolResultEntry, type Cursor, type EntryRecord } from "@earendil-works/pi-durable";
import { Effect } from "effect";
import {
  operation,
  problem,
  type Part,
  type Command,
  type Evidence,
  type Decision,
  type Claim,
} from "../check/index.ts";
import type { Location } from "../tools/index.ts";
import type { Side } from "../contracts/index.ts";
import { hashBytes, type Digest, type Json } from "../snapshot/index.ts";
import { type Call, submit } from "./document.ts";
import { durable, redact } from "./errors.ts";
import { select, current } from "./parts.ts";
import type { Input } from "./protocol.ts";

export function op(c: Call, command: Command, request: Json, step: string = command.kind) {
  const { api, batch } = c;
  // The reducer binds the owner task. Each actual tool invocation also has its own task ID.
  return operation(
    c.doc.run,
    {
      actor: batch?.role ?? "root",
      conversation: api.conversationId,
      task: batch?.task ?? api.taskId,
      callId: api.callId,
      atMs: api.now(),
      step: [step, api.taskId],
    },
    command,
    request,
  );
}
const observe = Effect.fn("tenet.review.observe")(function* (
  c: Call,
  claim: Claim,
  kind: Evidence["kind"],
  side: Side,
  source: Digest,
  text: string,
  location: Location | null,
  truncated: boolean,
  request: Json,
  step = "observe",
  metadata: Pick<Evidence, "search" | "parent" | "consultation" | "attempt" | "range"> & {
    readCall?: string | null;
  } = {},
) {
  if (redact(text) !== text) return yield* problem("Sensitive evidence withheld");
  const excerpt = yield* c.job.store.put(new TextEncoder().encode(text));
  const { readCall, ...details } = metadata;
  const evidence: Evidence = {
    ...details,
    id: "pending",
    claim: claim.id,
    kind,
    cell: claim.cell,
    side,
    source,
    location,
    excerpt,
    conversation: c.api.conversationId,
    task: c.batch?.task ?? c.api.taskId,
    call: readCall ?? c.api.callId,
    receipt: null,
    truncated,
    origin: null,
  };
  const result = yield* submit(c, op(c, { kind: "observe", evidence: [evidence] }, request, step));
  const id = result.reply.ids[0];
  if (!result.reply.ok || !id)
    return yield* problem(result.reply.errors.join(", ") || "No observation");
  c.doc = result.doc;
  return { ref: id };
});
type Span = Exclude<NonNullable<typeof Input.Type.refs>[number], string>;
function contains(l: Location, span: Span) {
  const { startLine: line, startColumn: column, endLine, endColumn } = span;
  return (
    (line > l.line || (line === l.line && column >= l.column)) &&
    (endLine < l.endLine || (endLine === l.endLine && endColumn <= l.endColumn))
  );
}
function stale(e: Evidence, claim: Claim) {
  return e.attempt !== undefined && e.claim === claim.id && e.attempt !== claim.attempt;
}
function parent(e: Evidence, part: Part) {
  return {
    parent: e.parent ?? e.id,
    readCall: e.call,
    attempt: part.attempt,
    ...(e.consultation ? { consultation: e.consultation } : {}),
  };
}
const subspan = Effect.fn("tenet.review.subspan")(function* (c: Call, part: Part, span: Span) {
  const e = c.doc.evidence.find(
    (e) =>
      e.id === span.ref &&
      e.conversation === c.api.conversationId &&
      !e.origin &&
      (e.claim === part.claim ||
        (c.batch?.role === "reviewer" &&
          e.task === c.batch.task &&
          c.batch.parts.some((p) => p.claim === e.claim))),
  );
  const claim = c.doc.claims.find((x) => x.id === part.claim);
  if (!claim || !e?.location) return yield* problem("Unknown observation");
  const { startLine: line, startColumn: column, endLine, endColumn, quote } = span;
  if (!contains(e.location, span)) return yield* problem("Quote outside observed range");
  const location = { path: e.location.path, line, column, endLine, endColumn };
  if (stale(e, claim)) return yield* problem("Stale citation");
  const seen = yield* observe(
    c,
    claim,
    e.kind === "search" ? "file" : e.kind,
    e.side,
    e.source,
    quote,
    location,
    e.truncated || !!e.range?.start,
    span,
    "span/" + part.claim + "/" + span.ref + "/" + line + "/" + column,
    parent(e, part),
  );
  return seen.ref;
});
const selection = Effect.fnUntraced(function* (c: Call, d: typeof Input.Type) {
  const target = d.claim ?? d.part;
  if (!target || (d.claim && d.part)) return yield* problem("Supply claim or part");
  const part = select(c.job, c.doc, target, c.batch);
  if (!part) return yield* problem("Unknown or unassigned claim");
  return part;
});
const evidence = Effect.fnUntraced(function* (
  c: Call,
  part: Part,
  items: NonNullable<typeof Input.Type.refs>,
) {
  const refs: string[] = [];
  let selected = c.batch ? part : current(c.doc, part);
  for (const ref of items) {
    if (typeof ref === "string") {
      refs.push(ref);
      continue;
    }
    const before = c.doc.claims.find((x) => x.id === part.claim);
    if (!c.batch && before?.version !== selected.version) return yield* problem("Stale part");
    refs.push(yield* subspan(c, selected, ref));
    const after = c.doc.claims.find((x) => x.id === part.claim);
    if (!c.batch && after) selected = { ...selected, version: after.version };
  }
  return { part: selected, refs };
});
export const decisions = Effect.fn("tenet.review.decisions")(function* (
  c: Call,
  inputs: readonly (typeof Input.Type)[],
) {
  yield* committed(c, inputs);
  const result: Decision[] = [];
  for (const d of inputs) {
    const part = yield* selection(c, d);
    result.push({
      ...(yield* evidence(c, part, d.refs ?? [])),
      outcome: d.outcome,
      reason: d.reason,
      receipts: d.receipts ?? [],
      counterexample: d.counterexample ?? null,
      defects: d.defects ?? [],
      proposal: c.batch ? c.batch.proposal : null,
      id: "pending",
      worker: "pending",
    });
  }
  return result;
});

function matches(entry: EntryRecord, delivery: import("../check/index.ts").Delivery) {
  const [message] = entry.model ?? [];
  if (message?.role !== "toolResult" || message.isError || message.toolCallId !== delivery.call)
    return false;
  const [block, ...rest] = message.content;
  return (
    !rest.length &&
    block?.type === "text" &&
    hashBytes(new TextEncoder().encode(block.text)) === delivery.text
  );
}
function confirmed(entry: EntryRecord, needed: Map<number, import("../check/index.ts").Delivery>) {
  if (!ToolResultEntry.is(entry) || !entry.byTaskId) return;
  const delivery = needed.get(entry.byTaskId);
  if (!delivery || entry.conversationId !== delivery.conversation) return;
  if (matches(entry, delivery)) needed.delete(entry.byTaskId);
}
const linked = Effect.fnUntraced(function* (c: Call, inputs: readonly (typeof Input.Type)[]) {
  const needed = new Map<number, import("../check/index.ts").Delivery>();
  for (const item of inputs.flatMap((d) => d.refs ?? [])) {
    const id = typeof item === "string" ? item : item.ref;
    const e = c.doc.evidence.find((e) => e.id === id);
    if (!e?.consultation) continue;
    const d = c.doc.deliveries?.find(
      (d) =>
        d.call === e.call &&
        d.conversation === c.api.conversationId &&
        d.refs.includes(e.receipt ?? e.parent ?? e.id) &&
        d.consultations.includes(e.consultation ?? e.source),
    );
    if (!d) return yield* problem("No delivery for citation");
    needed.set(d.task, d);
  }
  return needed;
});
const committed = Effect.fnUntraced(function* (c: Call, inputs: readonly (typeof Input.Type)[]) {
  const needed = yield* linked(c, inputs);
  if (!needed.size) return;
  const { api, context } = c;
  let cursor: Cursor | undefined;
  do {
    const page = yield* durable(() =>
      api.commit(
        (tx) => tx.scanEntries({ conversationId: api.conversationId }, 100, cursor),
        context,
      ),
    );
    for (const entry of page.items) confirmed(entry, needed);
    cursor = page.next;
  } while (cursor !== undefined && needed.size);
  if (needed.size) return yield* problem("Missing committed tool result");
});
