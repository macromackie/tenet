import { Effect, Schema } from "effect";
import { ROOT_CONVERSATION_ID, type Harness, type Cursor } from "@earendil-works/pi-durable";
import { readdirSync } from "node:fs";
import { problem, type ReviewJob } from "../../check/index.ts";
import { ctx, inspect } from "../journal/harness.ts";
import { document, snapshot, matches } from "../journal/pi-document.ts";
import { ledger, validLedger } from "../provider/ledger.ts";
import { durable, unavailable } from "../journal/review-errors.ts";
import type { Assignments } from "../journal/tracing.ts";
import { Binding } from "../journal/archive-links.ts";

export const restore = Effect.fnUntraced(function* ({
  h,
  assignments,
}: {
  h: Harness;
  assignments: Assignments;
}) {
  const doc = yield* snapshot(h);
  const saved = yield* durable(() => h.snapshot(document, ctx));
  const judges = Object.values(saved?.calls ?? {}).filter(Schema.is(Binding));
  let cursor: Cursor | undefined;
  do {
    const page = yield* durable(() =>
      h.commit((tx) => tx.scanConversations({ order: "ascending" }, 100, cursor), ctx),
    );
    for (const record of page.items) {
      const b = doc.batches.find((x) => x.conversation === record.id);
      const judge = judges.find((j) => j.conversation === record.id);
      if (!b && !judge && record.id !== ROOT_CONVERSATION_ID) continue;
      const assignment = judge
        ? { role: "rubric" as const, id: judge.rubric }
        : b
          ? { role: b.role, id: String(b.task), verification: !!b.proposal }
          : { role: "coordinator" as const, id: "root" };
      yield* durable(() =>
        h.commit((tx) => Effect.runPromise(assignments.bind(tx, record.id, assignment)), ctx),
      );
    }
    cursor = page.next;
  } while (cursor !== undefined);
});

export const preflight = Effect.fnUntraced(function* (job: ReviewJob) {
  const dir = job.lease.directory;
  const empty = yield* Effect.try({ try: () => readdirSync(dir).length === 0, catch: unavailable });
  if (empty) return;
  const saved = yield* inspect(dir, (h) =>
    Effect.gen(function* () {
      const doc = yield* durable(() => h.snapshot(document, ctx));
      const book = yield* durable(() => h.snapshot(ledger, ctx));
      if (book && !validLedger(book, job.lease.deadlineMs))
        return yield* problem("Incompatible budget ledger");
      if (doc?.linkVersion !== 3) return yield* problem("Incompatible abandoned session");
      return yield* snapshot(h);
    }),
  );
  if (!matches(job, saved)) return yield* problem("Abandoned session identity mismatch");
});
