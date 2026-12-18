import { Effect } from "effect";
import {
  AssistantEntry,
  ToolResultEntry,
  type Harness,
  type EntryRecord,
  type Cursor,
} from "@earendil-works/pi-durable";
import {
  type ChecklistDoc,
  StoredChecklist,
  archivedChecklist,
  type EntryLink,
  problem,
  bytes,
  parse,
  type Archive,
} from "../check/index.ts";
import { ctx, inspect } from "./harness.ts";
import { durable, unavailable } from "./errors.ts";
import { document } from "./document.ts";
import { archivedState } from "./state.ts";

import { links, calls } from "./archive-links.ts";
import { verifiedReceipts } from "./receipts.ts";
import { hashBytes, fingerprint } from "../snapshot/index.ts";

export const entries = Effect.fn("tenet.review.entries")(function* (h: Harness) {
  const rows = new Map<string, EntryRecord>();
  let cursor: Cursor | undefined;
  do {
    const page = yield* durable(() =>
      h.commit((tx) => tx.scanConversations({ order: "ascending" }, 100, cursor), ctx),
    );
    for (const record of page.items) {
      const conversation = yield* durable(() => h.conversation(record.id, ctx));
      if (!conversation) return yield* problem("Missing archived conversation");
      let next: Cursor | undefined;
      do {
        const chunk = yield* durable(() =>
          conversation.entries({ order: "ascending" }, 100, next, ctx),
        );
        for (const entry of chunk.items) rows.set(entry.conversationId + "/" + entry.id, entry);
        next = chunk.next;
      } while (next !== undefined);
    }
    cursor = page.next;
  } while (cursor !== undefined);
  return [...rows.values()];
});
const journal = Effect.fnUntraced(function* (
  h: Harness,
  doc: ChecklistDoc,
  sealed?: readonly EntryLink[],
) {
  const rows = yield* entries(h);

  // Older archives indexed a whole assignment at each entry. Reconstruct only in memory.
  const saved = yield* durable(() => h.snapshot(document, ctx));
  const rebuilt = links(doc, rows, saved?.calls ?? {});
  if (sealed && saved?.linkVersion && fingerprint(rebuilt) !== fingerprint(sealed))
    return yield* problem("Archive links disagree with committed entries");
  return { rows, links: rebuilt };
});
export const scanArchive = Effect.fn("tenet.review.scanArchive")(function* (dir: string) {
  return yield* inspect(dir, (h) =>
    Effect.gen(function* () {
      const saved = yield* durable(() => h.snapshot(document, ctx));
      const doc = yield* Effect.try({ try: () => archivedState(saved?.state), catch: unavailable });
      return links(doc, yield* entries(h), saved?.calls ?? {}, !saved?.linkVersion);
    }),
  );
});

// A terminating tool round ends after the last matching result, beyond its assistant entry.
export function roundEnd(all: EntryRecord[], answer: EntryRecord) {
  const pending = new Set(calls(answer));
  let last = answer;
  for (const entry of all) {
    if (entry.id <= answer.id) continue;
    if (AssistantEntry.is(entry)) return null;
    if (ToolResultEntry.is(entry)) {
      for (const id of calls(entry)) if (!pending.delete(id)) return null;
      last = entry;
    }
  }
  return pending.size ? null : last;
}
function verifySeal(archive: Archive, raw: Uint8Array) {
  const { seal, report, manifest } = archive;
  return !(
    hashBytes(raw) !== seal.document ||
    hashBytes(bytes(archive.links)) !== seal.entries ||
    hashBytes(Buffer.concat([bytes(seal), Buffer.from("\n")])) !== manifest ||
    hashBytes(
      Buffer.concat([
        bytes(archive.legacy ? { ...report, maintenance: archive.legacy } : report),
        Buffer.from("\n"),
      ]),
    ) !== seal.report ||
    seal.id !== report.id ||
    seal.run !== report.run ||
    archive.missing.length
  );
}
export const load = Effect.fn("tenet.review.history")(function* (archive: Archive) {
  const { seal, report } = archive;
  const raw = yield* archive.get(seal.document);
  if (!verifySeal(archive, raw)) return yield* problem("Unverified or expired archive");
  const doc = archivedChecklist(yield* parse(StoredChecklist, raw));
  if (
    doc.run !== seal.run ||
    doc.identity !== seal.identity ||
    doc.phase !== "closed" ||
    doc.plan !== report.plan
  )
    return yield* problem("Unverified history document");
  const { rows, links } = archive.pi
    ? yield* inspect(archive.pi, (h) => journal(h, doc, archive.links))
    : { rows: [], links: archive.links };
  const index = new Map(rows.map((e) => [e.conversationId + "/" + e.id, e]));
  const receipts = yield* verifiedReceipts(archive, doc);
  return { archive: { ...archive, links }, doc, index, receipts };
});
export type History = Effect.Success<ReturnType<typeof load>>;
