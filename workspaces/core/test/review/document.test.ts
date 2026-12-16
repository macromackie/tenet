import { expect, test } from "bun:test";
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { createRegistry } from "@earendil-works/pi-durable";
import { createModels } from "@earendil-works/pi-ai";
import { check, fixture, options, script, direct } from "./harness.ts";
import { openHistory } from "../../src/storage/index.ts";
import { ctx, inspect, scopedHarness } from "../../src/review/harness.ts";
import { document, snapshot } from "../../src/review/document.ts";
import { detached, encodeState, writeState } from "../../src/review/state.ts";
import { ledger } from "../../src/review/ledger.ts";
import type { ChecklistDoc } from "../../src/check/index.ts";

test("sealed ledger joins committed answers without retaining a second transcript", async () => {
  using repo = fixture();
  const r = await check(repo.root, script(direct).stream);
  const book = await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const archive = yield* (yield* openHistory(repo.root)).read(r.run);
        if (!archive.pi) throw Error("Missing journal");
        return yield* inspect(archive.pi, (h) => Effect.promise(() => h.snapshot(ledger, ctx)));
      }),
    ),
  );
  const tickets = Object.values(book?.requests ?? {});
  expect(tickets).toHaveLength(4);
  expect(tickets.every((t) => t.entry && t.response && t.actual)).toBeTrue();
  expect(JSON.stringify(book)).not.toContain("mail.ts");
  expect(tickets.reduce((n, t) => n + (t.actual?.totalTokens ?? 0), 0)).toBe(r.spend.tokens);
});

function metered(doc: ChecklistDoc, requests: number) {
  const spend = { ...doc.activity.spend, requests };
  return { ...doc, activity: { ...doc.activity, spend } };
}
test("nested meter writes survive a Pi checkpoint with legacy states decoded in memory", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  await check(repo.root, script(direct).stream, options, events);
  const doc = events.at(-1);
  if (!doc) throw Error("Missing checklist");
  const rows = Array.from({ length: 120 }, () => doc.rows).flat();
  const large = { ...doc, rows };
  const legacy = Bun.zstdCompressSync(JSON.stringify(large)).toString("base64");
  expect(detached(legacy)).toEqual(large);
  const dir = join(repo.root, "scratch");
  const config = { models: createModels(), registry: createRegistry() };
  await Effect.runPromise(
    scopedHarness(dir, config, (h) =>
      Effect.promise(async () => {
        await h.commit(async (tx) => {
          (await tx.doc(document)).state = encodeState(large);
        }, ctx);
        for (let i = 1; i <= 35; i++) {
          await h.commit(async (tx) => writeState(await tx.doc(document), metered(large, i)), ctx);
        }
      }),
    ),
  );
  const replay = await Effect.runPromise(inspect(dir, snapshot));
  expect(replay).toEqual(metered(large, 35));
  const files = [...new Bun.Glob("**/doc-*.jsonl").scanSync(dir)];
  expect(files.length).toBeGreaterThan(0);
  for (const file of files) {
    const raw = readFileSync(join(dir, file), "utf8");
    const lines = raw.trim().split("\n");
    expect(lines.at(-1)?.length).toBeLessThan(512);
    expect(raw.length).toBeLessThan(4 * JSON.stringify(large).length);
  }
}, 20000);
