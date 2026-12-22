import { parse, records } from "../../src/check/index.ts";
import { scoped } from "../fixture.ts";
import { test, expect } from "bun:test";
import { Effect } from "effect";
import { brief } from "../../src/check/run/briefing.ts";
import { fixture, source } from "./driver.ts";
import { type Change } from "../../src/snapshot/index.ts";
function size(text: string) {
  return Buffer.byteLength(JSON.stringify(text));
}
test.concurrent("20 revisions rebuild independent bounded sections and retain the original worker pointer", async () => {
  using repo = fixture();
  const prior = await repo.run({ calls: 0, red: true });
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
test.concurrent("unsafe token counter falls back to a fixed packet", async () => {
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

import { openHistory } from "../../src/storage/index.ts";
test.concurrent("twenty successive dirty snapshots keep original observations and reopen a recurrence", async () => {
  using repo = fixture();
  const run = (red: boolean) => repo.run({ calls: 0, red });
  const first = await run(true);
  for (let n = 1; n <= 20; n++) {
    const recurrence = n === 20;
    repo.write("src/mail.ts", recurrence ? source : source + " + " + n);
    repo.write("revision.md", String(n));
    const result = await run(recurrence);
    expect(result.previous).toBe("R" + n);
    expect(result.exit).toBe(recurrence ? 1 : 0);
    expect(result.spend.requests).toBe(1);
    if (recurrence) expect(result.findings[0]?.fingerprint).toBe(first.findings[0]?.fingerprint);
  }
  await scoped(function* () {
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
  });
}, 60000);

test.concurrent("fresh changed and whole-tree assignments expose scope without prior hints", async () => {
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

for (const red of [false, true])
  test.concurrent("verified complete replay and cold parity, red=" + red, async () => {
    using repo = fixture();
    const script = { calls: 0, red };
    const run = () => repo.run(script);
    const first = await run();
    expect(first.exit).toBe(red ? 1 : 0);
    expect(first.complete).toBe(true);
    expect(first.rows[0]?.elapsedMs).toBeGreaterThan(0);
    const second = await run();
    expect(second.replayedFrom).toBe("R1");
    await scoped(function* () {
      const history = yield* openHistory(repo.root);
      const stored = Effect.fnUntraced(function* (run: string) {
        const archive = yield* history.read(run);
        const saved = yield* parse(records.plan, yield* archive.get(archive.seal.plan));
        expect(saved.id).toBe(archive.report.plan);
        expect(saved.attribution?.schema).toBe("tenet.impact/1");
        return saved.attribution;
      });
      expect(yield* stored(second.run)).toEqual(yield* stored(first.run));
    });
    expect(second.rows[0]?.why).toEqual([]);
    expect(second.rows[0]?.elapsedMs).toBe(0);
    expect(second.rows[0]?.state).toBe(red ? "fail" : "unchanged");
    expect(second.findings).toEqual(first.findings);
    expect(second.probes.launches + second.spend.requests).toBe(0);
    expect((await run()).claims[0]?.origin?.run).toBe("R1");
    expect(script.calls).toBe(1);
    repo.write("unrelated.md", "x");
    const changed = await run();
    expect(changed.replayedFrom).toBeNull();
    expect(script.calls).toBe(red ? 2 : 1);
    const fresh = await repo.run({ ...script, fresh: true });
    expect(fresh.exit).toBe(changed.exit);
    expect(fresh.spend.requests).toBe(1);
    expect(fresh.findings).toEqual(changed.findings);
  });

test("a prior failure only takes priority over broad fanout on an explicit reply", async () => {
  const input = {
    changes: [],
    prior: null,
    open: ["C1", "C2", "C3"],
    independent: ["C2"],
    rows: [],
    pointers: [],
  };
  const regular = await Effect.runPromise(brief(input, Buffer.byteLength));
  expect(regular).toContain('delegate({selection:"pending-semantic",partition:"auto"');
  const reply = await Effect.runPromise(brief({ ...input, recheck: true }, Buffer.byteLength));
  expect(reply).toContain('delegate({claims:["C2"],partition:"claim"');
});
