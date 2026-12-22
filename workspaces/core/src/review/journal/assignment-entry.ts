import { Effect } from "effect";
import { problem } from "../../check/index.ts";
import type { Call } from "./protocol.ts";
import { durable } from "./review-errors.ts";
import {
  ToolResultEntry,
  UserEntry,
  type ConversationId,
  type Cursor,
  type EntryId,
  type EntryRecord,
} from "@earendil-works/pi-durable";
import type { ChecklistDoc, Delivery, ReviewJob } from "../../check/index.ts";
import { hashBytes, type Digest } from "../../snapshot/index.ts";

function userEntryDigest(entry: EntryRecord): Digest | null {
  if (!UserEntry.is(entry) || entry.conversationId === 1) return null;
  const message = entry.model?.[0];
  if (message?.role !== "user") return null;
  const text =
    typeof message.content === "string"
      ? message.content
      : message.content.map((b) => (b.type === "text" ? b.text : "")).join("");
  return hashBytes(new TextEncoder().encode(text));
}

export function assignmentDelivery(doc: ChecklistDoc, entry: EntryRecord) {
  const digest = userEntryDigest(entry);
  if (!digest) return;
  return doc.deliveries?.find(
    (d) =>
      d.producer === "assignment" && d.conversation === entry.conversationId && d.text === digest,
  );
}

type JournalIndex = {
  lastEntryId?: EntryId;
  toolResults: Map<number, { call: string; text: Digest }>;
  assignments: Set<Digest>;
};

const journals = new WeakMap<ReviewJob, Map<ConversationId, JournalIndex>>();

function journalIndex(job: ReviewJob, conversationId: ConversationId) {
  let byConversation = journals.get(job);
  if (!byConversation) {
    byConversation = new Map();
    journals.set(job, byConversation);
  }
  let index = byConversation.get(conversationId);
  if (!index) {
    index = { toolResults: new Map(), assignments: new Set() };
    byConversation.set(conversationId, index);
  }
  return index;
}

function toolResultRecord(entry: EntryRecord) {
  if (!ToolResultEntry.is(entry) || !entry.byTaskId) return null;
  const [message] = entry.model ?? [];
  if (message?.role !== "toolResult" || message.isError) return null;
  const [block, ...rest] = message.content;
  if (rest.length || block?.type !== "text") return null;
  return {
    task: entry.byTaskId,
    call: message.toolCallId,
    text: hashBytes(new TextEncoder().encode(block.text)),
  };
}

function recordJournalEntry(entry: EntryRecord, index: JournalIndex) {
  const digest = userEntryDigest(entry);
  if (digest) {
    index.assignments.add(digest);
    return;
  }
  const result = toolResultRecord(entry);
  if (result) index.toolResults.set(result.task, { call: result.call, text: result.text });
}

function pruneConfirmedDeliveries(index: JournalIndex, needed: Map<number, Delivery>) {
  for (const [task, delivery] of needed) {
    if (delivery.producer === "assignment" && index.assignments.has(delivery.text)) {
      needed.delete(task);
      continue;
    }
    const hit = index.toolResults.get(task);
    if (hit && hit.call === delivery.call && hit.text === delivery.text) needed.delete(task);
  }
}

const linked = Effect.fnUntraced(function* (c: Call, ids: readonly string[]) {
  const needed = new Map<number, Delivery>();
  for (const id of ids) {
    const e = c.doc.evidence.find((e) => e.id === id);
    if (!e?.consultation)
      return yield* problem("Use a delivered E ref instead of " + id.slice(0, 64));
    const d = c.doc.deliveries?.find(
      (d) =>
        d.call === e.call &&
        d.conversation === c.api.conversationId &&
        d.refs.includes(e.receipt ?? e.parent ?? e.id) &&
        d.consultations.includes(e.consultation ?? e.source),
    );
    if (!d) return yield* problem("No delivery for " + id + " in this conversation");
    needed.set(d.task, d);
  }
  return needed;
});
export const committed = Effect.fnUntraced(function* (c: Call, ids: readonly string[]) {
  const needed = yield* linked(c, ids);
  if (!needed.size) return;
  const index = journalIndex(c.job, c.api.conversationId);
  pruneConfirmedDeliveries(index, needed);
  if (!needed.size) return;
  const { api, context } = c;
  let cursor: Cursor | undefined;
  const minEntryId = index.lastEntryId;
  do {
    const page = yield* durable(() =>
      api.commit(
        (tx) =>
          tx.scanEntries(
            {
              conversationId: api.conversationId,
              order: "ascending",
              ...(minEntryId !== undefined ? { minEntryId } : {}),
            },
            100,
            cursor,
          ),
        context,
      ),
    );
    for (const entry of page.items) {
      if (entry.id === index.lastEntryId) continue;
      recordJournalEntry(entry, index);
      if (index.lastEntryId === undefined || entry.id > index.lastEntryId) {
        index.lastEntryId = entry.id;
      }
    }
    pruneConfirmedDeliveries(index, needed);
    cursor = page.next;
  } while (cursor !== undefined && needed.size);
  if (needed.size) return yield* problem("Missing committed tool result");
});
