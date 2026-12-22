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
  type ReviewJob,
  StoredChecklist,
  decode,
  type EntryLink,
  problem,
  bytes,
  parse,
  type Archive,
} from "../../check/index.ts";
import { ctx, inspect } from "../journal/harness.ts";
import { durable } from "../journal/review-errors.ts";
import { document, readState } from "../journal/pi-document.ts";

import { links, calls, SavedCalls } from "../journal/archive-links.ts";
import { verifiedReceipts } from "../inspection/probe-receipts.ts";
import { hashBytes, fingerprint } from "../../snapshot/index.ts";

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
  return Object.freeze([...rows.values()]);
});
const journal = Effect.fnUntraced(function* ({
  h,
  rows,
  job,
  sealed,
}: {
  h: Harness;
  rows: readonly EntryRecord[];
  job?: ReviewJob;
  sealed?: { doc: ChecklistDoc; links: readonly EntryLink[] };
}) {
  const saved = yield* durable(() => h.snapshot(document, ctx));
  if (saved?.linkVersion !== 3) return yield* problem("Unsupported archive link version");
  const state = yield* readState(saved.state, job);
  const doc = sealed ? sealed.doc : state;
  if (state.run !== doc.run || state.identity !== doc.identity || state.plan !== doc.plan)
    return yield* problem("Archive checklist disagrees with journal");
  const commands = yield* decode(SavedCalls, saved.calls);
  const rebuilt = links({ doc, records: rows, saved: commands });
  if (sealed && fingerprint(rebuilt) !== fingerprint(sealed.links))
    return yield* problem("Archive links disagree with committed entries");
  return rebuilt;
});
export const sessionLinks = Effect.fnUntraced(function* (
  h: Harness,
  job: ReviewJob,
  rows: readonly EntryRecord[],
) {
  return yield* journal({ h, rows, job });
});
export const scanArchive = Effect.fn("tenet.review.scanArchive")(function* (dir: string) {
  return yield* inspect(dir, (h) =>
    entries(h).pipe(Effect.flatMap((rows) => journal({ h, rows }))),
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
export function availableHistory({ seal, report, missing, pi }: Archive) {
  return (
    !missing.length && seal.id === report.id && seal.run === report.run && (!seal.pi.length || !!pi)
  );
}
function verifySeal({ archive, raw }: { archive: Archive; raw: Uint8Array }) {
  const { seal, report, manifest } = archive;
  return !(
    hashBytes(raw) !== seal.document ||
    hashBytes(bytes(archive.links)) !== seal.entries ||
    hashBytes(Buffer.concat([bytes(seal), Buffer.from("\n")])) !== manifest ||
    hashBytes(Buffer.concat([bytes(report), Buffer.from("\n")])) !== seal.report ||
    !availableHistory(archive)
  );
}
export const load = Effect.fn("tenet.review.history")(function* (archive: Archive) {
  const { seal, report } = archive;
  const raw = yield* archive.get(seal.document);
  if (!verifySeal({ archive, raw })) return yield* problem("Unverified or expired archive");
  const doc = yield* parse(StoredChecklist, raw);
  if (
    doc.run !== seal.run ||
    doc.identity !== seal.identity ||
    doc.phase !== "closed" ||
    doc.plan !== report.plan
  )
    return yield* problem("Unverified history document");
  const rows = archive.pi
    ? yield* inspect(archive.pi, (h) =>
        entries(h).pipe(
          Effect.tap((rows) => journal({ h, rows, sealed: { doc, links: archive.links } })),
        ),
      )
    : [];
  const index = new Map(rows.map((e) => [e.conversationId + "/" + e.id, e]));
  const receipts = yield* verifiedReceipts(archive, doc);
  return { archive, doc, index, receipts };
});
export type History = Effect.Success<ReturnType<typeof load>>;
