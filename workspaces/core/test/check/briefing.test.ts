import { test, expect } from "bun:test";
import { Effect } from "effect";
import { brief } from "../../src/check/index.ts";
import { check, fixture, source } from "./driver.ts";
import type { Change } from "../../src/snapshot/index.ts";
function size(text: string) {
  return Buffer.byteLength(JSON.stringify(text));
}
test("20 revisions rebuild independent bounded sections and retain the original worker pointer", async () => {
  using repo = fixture();
  const prior = await Effect.runPromise(check(repo.root, { calls: 0, red: true }));
  const pointer = {
    run: "R1",
    finding: "F1",
    worker: "W2",
    conversation: 2,
    entry: 38,
    call: "read",
    location: null,
    artifact: null,
  };
  const giant = '💥\\"\n'.repeat(3000);
  for (let i = 1; i <= 20; i++) {
    const change: Change = {
      kind: "rename",
      before: { path: "old" + i, lane: "generated", entry: null },
      after: { path: "new" + i, lane: "generated", entry: null },
      match: "hint",
    };
    const changes = [
      change,
      {
        ...change,
        after: { ...change.after, path: giant, lane: "generated" as const, entry: null },
      },
    ];
    const why = Array.from(Array(100).keys(), (n) => ({
      kind: "caller",
      key: "jobs",
      before: null,
      after: null,
      detail: "revision " + i + " file " + n,
    }));
    const rows = prior.rows.map((r) => ({ ...r, why, settled: false }));
    const packet = await Effect.runPromise(
      brief(
        { prior, rows, changes, pointers: [pointer, { ...pointer, call: giant }] },
        Buffer.byteLength,
      ),
    );
    verify(packet, i);
  }
});
test("unsafe token counter falls back to a fixed packet", async () => {
  const text = await Effect.runPromise(
    brief({ changes: [], prior: null, rows: [], pointers: [] }, () => NaN),
  );
  expect(size(text)).toBeLessThan(400);
  expect(text).toContain("checklist");
});

function verify(packet: string, i: number) {
  const a = packet.indexOf("Verified history"),
    b = packet.indexOf("Reopened");
  expect(size(packet.slice(0, a))).toBeLessThanOrEqual(1000);
  expect(size(packet.slice(a, b))).toBeLessThanOrEqual(2000);
  expect(size(packet.slice(b))).toBeLessThanOrEqual(1000);
  expect(size(packet)).toBeLessThanOrEqual(4000);
  expect(packet).toContain("old" + i);
  expect(packet).toContain("new" + i);
  expect(packet).toContain("revision " + i + " file");
  expect(packet).toContain("R1/F1");
  expect(packet).toContain("W2 conversation 2 entry 38");
  expect(packet).not.toContain("SECRET_FIX");
  expect(packet.match(/cursor/g)).toHaveLength(3);
}

import { join } from "node:path";
import { writeFileSync } from "node:fs";
import { openHistory } from "../../src/storage/index.ts";
test("twenty successive dirty snapshots keep original observations and reopen a recurrence", async () => {
  using repo = fixture();
  const run = (red: boolean) => Effect.runPromise(check(repo.root, { calls: 0, red }));
  const first = await run(true);
  for (let n = 1; n <= 20; n++) {
    const recurrence = n === 20;
    writeFileSync(join(repo.root, "src/mail.ts"), recurrence ? source : source + " + " + n);
    writeFileSync(join(repo.root, "revision.md"), String(n));
    const result = await run(recurrence);
    expect(result.previous).toBe("R" + n);
    expect(result.exit).toBe(recurrence ? 1 : 0);
    expect(result.spend.requests).toBe(1);
    if (recurrence) expect(result.findings[0]?.fingerprint).toBe(first.findings[0]?.fingerprint);
  }
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const store = yield* openHistory(repo.root);
        const original = yield* store.read("R1");
        expect(original.links[0]?.entry).toBe(7);
        for (let n = 2; n <= 21; n++) {
          const a = yield* store.read("R" + n);
          if (!a.seal.packet) throw Error("Missing submitted packet");
          const content = new TextDecoder().decode(yield* a.get(a.seal.packet));
          expect(size(content)).toBeLessThanOrEqual(4000);
          expect(content).toContain("src/mail.ts");
          expect(content).not.toContain("SECRET_FIX");
          expect(content.match(/Verified history/g)).toHaveLength(1);
        }
      }),
    ),
  );
}, 30000);

test("fresh changed and whole-tree assignments expose scope without prior hints", async () => {
  for (const scope of ["changed", "all"] as const) {
    const packet = await Effect.runPromise(
      brief(
        {
          scope,
          prior: null,
          changes: [],
          pointers: [],
          rows: [],
          open: ["C1 mail#send"],
        },
        Buffer.byteLength,
      ),
    );
    expect(packet).toContain(scope);
    expect(packet).toContain("C1 mail#send");
    expect(packet).not.toMatch(/previous|history/iu);
  }
});
