import { assignmentDelivery } from "./assignment-entry.ts";
import { ToolResultEntry, type Cursor, type EntryRecord } from "@earendil-works/pi-durable";
import { Effect } from "effect";
import {
  operation,
  problem,
  type Part,
  type Op,
  type Evidence,
  type Decision,
  type Claim,
} from "../check/index.ts";
import type { Location } from "../tools/index.ts";
import { hashBytes, type Json } from "../snapshot/index.ts";
import { type Call, submit } from "./document.ts";
import { durable, redact } from "./errors.ts";
import { select, current } from "./parts.ts";
import { quoteMatches, type Input } from "./protocol.ts";

type OperationInput = { c: Call; command: Op["command"]; request: Json; step?: string };
export function op({ c, command, request, step = command.kind }: OperationInput) {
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
type Span = Exclude<NonNullable<typeof Input.Type.refs>[number], string>;
type CitationInput = { c: Call; part: Part; span: Span };
type Match = { source: Evidence; location: Location; quote: string };
type ObservationInput = Match & { c: Call; part: Part; claim: Claim };

function provenance({ source, part, c }: ObservationInput) {
  return {
    parent: source.parent ?? source.id,
    attempt: part.attempt,
    ...(source.consultation ? { consultation: source.consultation } : {}),
    kind: source.kind === "search" ? ("file" as const) : source.kind,
    side: source.side,
    source: source.source,
    conversation: c.api.conversationId,
    task: c.batch?.task ?? c.api.taskId,
    call: source.call ?? c.api.callId,
    truncated: source.truncated || !!source.range?.start,
  };
}
const observe = Effect.fn("tenet.review.observe")(function* (input: ObservationInput) {
  const { c, claim, part, source, location, quote } = input;
  if (redact(quote) !== quote) return yield* problem("Sensitive evidence withheld");
  const excerpt = yield* c.job.store.put(new TextEncoder().encode(quote));
  const evidence: Evidence = {
    ...provenance(input),
    id: "pending",
    claim: claim.id,
    cell: claim.cell,
    location,
    excerpt,
    receipt: null,
    origin: null,
  };
  const step = ["span", part.claim, source.id, location.line, location.column, excerpt].join("/");
  const command: Op["command"] = { kind: "observe", evidence: [evidence] };
  const result = yield* submit(
    c,
    op({ c, command, request: { ref: source.id, location, quote }, step }),
  );
  const id = result.reply.ids[0];
  if (!result.reply.ok || !id)
    return yield* problem(result.reply.errors.join(", ") || "No observation");
  c.doc = result.doc;
  return id;
});
function visible({ c, part, span, e }: CitationInput & { e: Evidence }) {
  if (!e.consultation || e.origin || e.conversation !== c.api.conversationId) return false;
  if ("ref" in span) {
    if (e.id !== span.ref) return false;
  } else if (e.parent || e.location?.path !== span.path || e.side !== span.side) return false;
  return assigned({ c, part, source: e });
}
function assigned({ c, part, source }: Pick<ObservationInput, "c" | "part" | "source">) {
  const owner = c.doc.claims.find((x) => x.id === source.claim);
  if (!owner || source.attempt !== owner.attempt) return false;
  return (
    source.claim === part.claim ||
    (c.batch?.proposal === null &&
      source.task === c.batch.task &&
      c.batch.parts.some((p) => p.claim === source.claim))
  );
}
const resolveQuote = Effect.fn("tenet.review.subspan")(function* (input: CitationInput) {
  const { c, span } = input;
  const matches = new Map<string, Match>();
  for (const source of c.doc.evidence) {
    if (!source.location || !visible({ ...input, e: source })) continue;
    const bytes = yield* c.job.store.get(source.excerpt);
    if (hashBytes(bytes) !== source.excerpt) return yield* problem("Damaged excerpt");
    const text = new TextDecoder("utf8", { ignoreBOM: true }).decode(bytes);
    for (const location of quoteMatches({ text, base: source.location, span })) {
      const key = location.line + "/" + location.column;
      matches.set(key, { source, location, quote: span.quote });
    }
  }
  const all = [...matches.values()];
  const options = all.length > 1 ? all.filter((m) => m.location.line === span.startLine) : all;
  if (options.length !== 1 || !options[0])
    return yield* problem("Missing or ambiguous delivered quote");
  return options[0];
});
const selection = Effect.fnUntraced(function* (c: Call, d: typeof Input.Type) {
  const target = d.claim ?? d.part;
  if (!target || (d.claim && d.part)) return yield* problem("Supply claim or part");
  const part = select(c.job, c.doc, target, c.batch);
  if (!part) return yield* problem("Unknown or unassigned claim");
  return part;
});
const evidence = Effect.fnUntraced(function* ({
  c,
  part,
  items,
}: {
  c: Call;
  part: Part;
  items: readonly (string | Match)[];
}) {
  const refs: string[] = [];
  let selected = c.batch ? part : current(c.doc, part);
  for (const ref of items) {
    if (typeof ref === "string") {
      refs.push(ref);
      continue;
    }
    const before = c.doc.claims.find((x) => x.id === part.claim);
    if (!c.batch && before?.version !== selected.version) return yield* problem("Stale part");
    if (!before) return yield* problem("Unknown claim");
    refs.push(yield* observe({ c, part: selected, claim: before, ...ref }));
    const after = c.doc.claims.find((x) => x.id === part.claim);
    if (!c.batch && after) selected = { ...selected, version: after.version };
  }
  return { part: selected, refs };
});
function anchored({
  items,
  defect,
}: {
  items: readonly (string | Match)[];
  defect: Decision["defects"][number];
}) {
  const anchors = items.filter(
    (item): item is Match =>
      typeof item !== "string" &&
      item.quote === defect.anchor &&
      item.location.path === defect.location?.path,
  );
  const [match] = anchors;
  return match && anchors.length === 1 ? { ...defect, location: match.location } : defect;
}
const prepare = Effect.fnUntraced(function* ({
  c,
  inputs,
}: {
  c: Call;
  inputs: readonly (typeof Input.Type)[];
}) {
  const prepared = [];
  const ids: string[] = [];
  for (const d of inputs) {
    const part = yield* selection(c, d);
    const items = [];
    for (const span of d.refs ?? []) {
      const item = typeof span === "string" ? span : yield* resolveQuote({ c, part, span });
      ids.push(typeof item === "string" ? item : item.source.id);
      items.push(item);
    }
    prepared.push({ part, d, items });
  }
  yield* committed(c, ids);
  return prepared;
});
export const decisions = Effect.fn("tenet.review.decisions")(function* (
  c: Call,
  inputs: readonly (typeof Input.Type)[],
) {
  const prepared = yield* prepare({ c, inputs });
  const result: Decision[] = [];
  for (const { part, d, items } of prepared) {
    result.push({
      ...(yield* evidence({ c, part, items })),
      outcome: d.outcome,
      reason: d.reason,
      receipts: d.receipts ?? [],
      counterexample: d.counterexample ?? null,
      ...(d.equivalence ? { equivalence: d.equivalence } : {}),
      defects: (d.defects ?? []).map((defect) => anchored({ items, defect })),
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
const linked = Effect.fnUntraced(function* (c: Call, ids: readonly string[]) {
  const needed = new Map<number, import("../check/index.ts").Delivery>();
  for (const id of ids) {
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
const committed = Effect.fnUntraced(function* (c: Call, ids: readonly string[]) {
  const needed = yield* linked(c, ids);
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
    for (const entry of page.items) {
      const assignment = assignmentDelivery(c.doc, entry);
      if (assignment && needed.get(assignment.task) === assignment) needed.delete(assignment.task);
      else confirmed(entry, needed);
    }
    cursor = page.next;
  } while (cursor !== undefined && needed.size);
  if (needed.size) return yield* problem("Missing committed tool result");
});
