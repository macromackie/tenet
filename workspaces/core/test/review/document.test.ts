import { scoped } from "../fixture.ts";
import { expect, test } from "bun:test";
import { Effect } from "effect";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { copyJson, type JsonValue } from "@earendil-works/chord/json";
import { createRegistry, defineDoc } from "@earendil-works/pi-durable";
import { createModels } from "@earendil-works/pi-ai";
import { check, fixture, options, script, direct } from "./harness.ts";
import { openHistory } from "../../src/storage/index.ts";
import { ctx, inspect, scopedHarness } from "../../src/review/journal/harness.ts";
import { document, snapshot } from "../../src/review/journal/pi-document.ts";
import { detached, encodeState, writeState } from "../../src/review/journal/checklist-state.ts";
import { ledger } from "../../src/review/provider/ledger.ts";
import { scanArchive } from "../../src/review/history/load-archive.ts";
import { host, type ChecklistDoc } from "../../src/check/index.ts";

test.concurrent("sealed ledger joins committed answers without retaining a second transcript", async () => {
  using repo = fixture();
  const r = await check(repo.root);
  const book = await scoped(function* () {
    const archive = yield* (yield* openHistory(repo.root)).read(r.run);
    if (!archive.pi) throw Error("Missing journal");
    return yield* inspect(archive.pi, (h) => Effect.promise(() => h.snapshot(ledger, ctx)));
  });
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
test.concurrent("nested meter writes survive a Pi checkpoint and compressed state is rejected", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  await check(repo.root, script(direct).stream, options, events);
  const doc = events.at(-1);
  if (!doc) throw Error("Missing checklist");
  const rows = Array.from({ length: 120 }, () => doc.rows).flat();
  const large = { ...doc, rows };
  const legacy = Bun.zstdCompressSync(JSON.stringify(large)).toString("base64");
  expect(() => detached(legacy)).toThrow();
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

test("archive scans reject old Pi envelopes, unversioned links and full operation records", async () => {
  using repo = fixture();
  const events: ChecklistDoc[] = [];
  await check(repo.root, script(direct).stream, options, events);
  const doc = events.at(-1);
  const reply = doc?.operations[0]?.reply;
  if (!doc || !reply) return expect.unreachable("Missing committed operation");
  const op = host(doc.run, { kind: "meter", spend: doc.activity.spend }, 1);
  const base = { packet: null, root: null, answer: null, assignments: {}, calls: {} };
  const full = copyJson({ op, reply, call: "tool" });
  const journals: [number, Record<string, JsonValue>, "Success" | "Failure"][] = [
    [3, { linkVersion: 3 }, "Success"],
    [2, { linkVersion: 2, reminder: false }, "Failure"],
    [3, {}, "Failure"],
    [3, { linkVersion: 3, calls: { "1": full } }, "Failure"],
  ];
  for (const [index, [version, fields, expected]] of journals.entries()) {
    const dir = join(repo.root, "journal-" + index);
    const saved = defineDoc<Record<string, JsonValue>>({
      kind: "tenet.checklist",
      scope: "session",
      version,
      initial: () => ({ ...base, ...fields, state: null }),
      checkpointWhen: () => true,
    });
    const config = { models: createModels(), registry: createRegistry() };
    await Effect.runPromise(
      scopedHarness(dir, config, (h) =>
        Effect.promise(() =>
          h.commit(async (tx) => {
            const draft = await tx.doc(saved);
            draft.state = encodeState(doc);
          }, ctx),
        ),
      ),
    );
    expect((await Effect.runPromise(Effect.result(scanArchive(dir))))._tag).toBe(expected);
  }
});
