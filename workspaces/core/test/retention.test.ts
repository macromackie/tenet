import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Effect, type Scope } from "effect";
import * as E from "../src/evidence/index.ts";
import * as K from "../src/kernel/index.ts";
import { openHistory, openStore, type Store } from "../src/storage/index.ts";
import { DEFAULT_RETENTION, type Budget } from "../src/storage/retention.ts";

let root: string;
const disk = (...parts: string[]) => join(root, ".tenet", ...parts);
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-retention-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: (store: Store) => Scenario, budget?: Budget) {
  test(name, () => {
    const run = Effect.flatMap(openStore(root, budget), (store) => Effect.gen(() => body(store)));
    return Effect.runPromise(Effect.scoped(run));
  });
}

function seal(run: string, subject = "a.ts") {
  const identity = { cell: "head/head", clause: "api#exports", subject, scope: "file" } as const;
  const id = K.fingerprint(identity);
  const obligation: E.Proof["obligation"] = {
    ...identity,
    id,
    target: subject,
    requirement: K.fingerprint("public exports"),
    binding: { kind: "embedded", rule: "exports" },
  };
  const inventory: E.Manifest["inventory"] = {
    basePolicy: K.fingerprint("base policy"),
    policy: K.fingerprint("policy"),
    baseSnapshot: K.fingerprint("base"),
    snapshot: K.fingerprint("head"),
    scope: "changed",
    mode: "mechanical",
    items: [obligation],
    emptyReason: null,
  };
  const value = { id, support: { subject }, gap: null, failures: [] };
  const key = { name: "exports", version: 1, input: id };
  const trace = { value, root: { key, hash: K.fingerprint(value) }, deps: [], reused: false };
  const proof = { obligation, verifier: "embedded:exports", trace };
  return E.seal(run, inventory, [{ id, outcome: "holds", proof }], { total_ms: 1 }, "finished");
}

function retainedBytes() {
  const contents = fs.readdirSync(disk(), { recursive: true, encoding: "utf8" });
  return contents.reduce((total, name) => {
    const info = fs.lstatSync(disk(name));
    return total + (info.isFile() ? info.size : 0);
  }, 0);
}

check(
  "publication keeps shared proofs and limits advice to the newest 20 retained runs",
  function* (store) {
    expect(DEFAULT_RETENTION.runs).toBe(50);
    yield* store.publish(yield* seal("old", "unique.ts"));
    yield* store.publish(yield* seal("R1"));
    const prior = yield* Effect.forEach(
      Array.from({ length: 19 }, (...[, i]) => "R" + (i + 2)),
      (id) => seal(id),
    );
    for (const run of prior) yield* store.publish(run);
    yield* store.publish(yield* seal("R21"));
    yield* store.publish(yield* seal("R22"));
    expect(fs.readdirSync(disk("runs"))).toHaveLength(21);
    expect(yield* store.read("old")).toBeNull();
    expect(yield* store.read("R1")).toBeNull();
    expect(yield* store.read("R2")).toEqual(yield* seal("R2"));
    const latest = yield* seal("R22");
    expect(yield* store.read(null)).toEqual(latest);
    expect(fs.readdirSync(disk("objects"))).toHaveLength(1);
    expect((yield* store.readPlaybook()).generatedFromRuns).toEqual(
      Array.from({ length: 20 }, (...[, i]) => "R" + (22 - i)),
    );
  },
  { ...DEFAULT_RETENTION, runs: 21 },
);

check(
  "automatic byte pressure evicts an oversized session while preserving the sealed proof",
  function* (store) {
    yield* store.publish(yield* seal("old"));
    const active = yield* store.sessionDirectory("latest");
    const file = join(active, "events.jsonl");
    fs.writeFileSync(file, "");
    fs.truncateSync(file, 256 * 1024 * 1024);
    const latest = yield* seal("latest");
    yield* store.publish(latest);
    expect(yield* store.read("old")).toBeNull();
    expect(yield* store.read(null)).toEqual(latest);
    expect(fs.existsSync(disk("runs", "latest", "pi"))).toBe(false);
    yield* store.gc({ runs: 1, bytes: 1 });
    expect(yield* store.read(null)).toEqual(latest);
  },
);

check("the byte limit charges each shared proof once across the retained runs", function* (store) {
  const first = yield* seal("first");
  const last = yield* seal("last");
  yield* store.publish(first);
  yield* store.publish(last);
  const bytes = retainedBytes();
  yield* store.gc({ runs: 50, bytes });
  expect(yield* store.read("first")).toEqual(first);
  yield* store.gc({ runs: 50, bytes: bytes - 1 });
  expect(yield* store.read("first")).toBeNull();
  expect(yield* store.read("last")).toEqual(last);
});

check(
  "a pinned reader delays session removal until a later collection, even with a larger budget",
  function* (store) {
    const active = yield* store.sessionDirectory("R1");
    fs.writeFileSync(join(active, "log"), "original");
    yield* store.publish(yield* seal("R1"));
    using reader = new Database(disk("index.sqlite"), { readonly: true });
    reader.run("BEGIN");
    reader.query("SELECT id FROM runs").all();
    yield* store.gc({ runs: 1, bytes: 1 });
    expect(yield* store.copySession("R1")).toBeNull();
    const path = disk("runs", "R1", "pi");
    expect(fs.readFileSync(join(path, "log"), "utf8")).toBe("original");
    reader.run("COMMIT");
    yield* store.gc({ runs: 50, bytes: Infinity });
    expect(fs.existsSync(path)).toBe(false);
    expect(yield* store.read(null)).toEqual(yield* seal("R1"));
  },
);

check("memo maintenance evicts old rows and their reverse edges together", function* (store) {
  const key = { name: "result", version: 1, input: null };
  const dep = { key: { ...key, name: "source" }, hash: K.fingerprint("value") };
  const memo = { key, value: "value", hash: dep.hash, deps: [dep] };
  yield* store.cache.replace(K.queryId(key), memo);
  using db = new Database(disk("index.sqlite"));
  db.run(`WITH RECURSIVE ids(n) AS (VALUES(1) UNION ALL SELECT n+1 FROM ids WHERE n < 49999)
          INSERT INTO memos (id, json, checksum) SELECT 'unused-' || n, '{}', '' FROM ids`);
  const fresh = { ...key, name: "new" };
  const id = K.queryId(fresh);
  yield* store.cache.replace(id, { ...memo, key: fresh });
  yield* store.publish(yield* seal("R1"));
  expect(yield* store.cache.load(K.queryId(key))).toBeNull();
  expect(yield* store.cache.dependents(K.queryId(dep.key))).toEqual([id]);
  expect(yield* store.cache.load(id)).toEqual({ ...memo, key: fresh });
  expect(db.query("SELECT 1 FROM memos LIMIT 1 OFFSET 20000").get()).toBeNull();
});

check(
  "advisory write failure cannot turn a committed publication into a failed check",
  function* (store) {
    yield* store.publish(yield* seal("R1"));
    fs.mkdirSync(disk("playbook.md"));
    yield* store.publish(yield* seal("R2"));
    expect(yield* store.read(null)).toEqual(yield* seal("R2"));
    expect(fs.readdirSync(disk()).filter((name) => name.includes("playbook"))).toEqual([
      "playbook.md",
    ]);
  },
);

check("GC charges shared evidence once and collects only unreachable files", function* (store) {
  const oldest = yield* seal("old", "unique.ts");
  const middle = yield* seal("middle");
  const latest = yield* seal("latest");
  for (const run of [oldest, middle, latest]) yield* store.publish(run);
  const staging = disk("runs", ".tmp-active");
  fs.mkdirSync(staging);
  yield* Effect.flip(store.gc({ runs: -1, bytes: 0 }));
  yield* Effect.flip(store.gc({ runs: 0, bytes: -1 }));
  yield* store.gc({ runs: 2, bytes: Infinity });
  expect(yield* store.read("old")).toBeNull();
  expect(fs.existsSync(disk("runs", "old"))).toBe(false);
  expect((yield* Effect.flip(store.publish(oldest))).message).toMatch(/already/);
  expect(fs.readdirSync(disk("objects"))).toHaveLength(1);

  const bytes = retainedBytes();
  yield* store.gc({ runs: 2, bytes });
  expect(yield* store.read("middle")).toEqual(middle);
  yield* store.gc({ runs: 2, bytes: bytes - 1 });
  expect(yield* store.read("middle")).toBeNull();
  expect(yield* store.read(null)).toEqual(latest);
  yield* store.gc({ runs: 2, bytes: 0 });
  expect(yield* store.read(null)).toBeNull();
  expect(fs.readdirSync(disk("objects"))).toEqual([]);
  expect(fs.existsSync(staging)).toBe(true);
});

check("GC defers reclamation while a WAL reader still sees the retired run", function* (store) {
  const history = yield* openHistory(root);
  const run = yield* seal("pinned");
  yield* store.publish(run);
  using reader = new Database(disk("index.sqlite"), { readonly: true });
  reader.run("BEGIN");
  expect(reader.query("SELECT id FROM runs").get()).toEqual({ id: "pinned" });
  const keep = { runs: 0, bytes: 0 };
  yield* store.gc(keep);
  expect(yield* history.read("pinned")).toBeNull();
  expect(fs.readFileSync(disk("runs", "pinned", "report.json"), "utf8")).toBe(run.bytes);
  expect(fs.readdirSync(disk("objects"))).toHaveLength(1);
  reader.run("COMMIT");
  yield* store.gc(keep);
  expect(fs.readdirSync(disk("runs"))).toEqual([]);
  expect(fs.readdirSync(disk("objects"))).toEqual([]);
});

check("scope exit releases session ownership after success and failure", function* (store) {
  for (const id of ["ok", "failed"]) {
    const claim = Effect.gen(function* () {
      const owner = yield* openStore(root);
      yield* owner.sessionDirectory(id);
      if (id === "failed") yield* owner.sessionDirectory("../invalid");
    });
    const result = yield* Effect.exit(Effect.scoped(claim));
    expect(result._tag).toBe(id === "ok" ? "Success" : "Failure");
    expect(yield* store.sessionDirectory(id)).toBe(disk("sessions", id));
  }
});

check(
  "a failed publication preserves both the active session and its trace for retry",
  function* (store) {
    const id = "retry";
    const onSpan = yield* store.createRunSpanSink(id);
    const active = yield* store.sessionDirectory(id);
    fs.writeFileSync(join(active, "log"), "original");
    const layer = K.makeJsonlTracerLayer(onSpan);
    yield* Effect.withSpan(Effect.void, "start").pipe(Effect.provide(layer));
    const trace = disk("runs", id, "traces.jsonl");
    const before = fs.readFileSync(trace, "utf8");
    using db = new Database(disk("index.sqlite"));
    db.run("CREATE TRIGGER fail BEFORE INSERT ON runs BEGIN SELECT RAISE(ABORT, 'fail'); END");
    const run = yield* seal(id);
    expect((yield* Effect.flip(store.publish(run)))._tag).toBe("StorageSqliteError");
    expect(fs.readFileSync(join(active, "log"), "utf8")).toBe("original");
    expect(fs.readFileSync(trace, "utf8")).toBe(before);
    db.run("DROP TRIGGER fail");
    yield* store.publish(run);
    expect(fs.readFileSync(trace, "utf8")).toBe(before);
    expect(fs.readFileSync(disk("runs", id, "pi", "log"), "utf8")).toBe("original");
    yield* store.gc({ runs: 0, bytes: 0 });
    expect(fs.existsSync(trace)).toBe(false);
  },
);

check(
  "damaged advisory data falls back to the seal and altered proof bytes invalidate advice",
  function* (store) {
    yield* store.publish(yield* seal("a"));
    const latest = yield* seal("b", "b.ts");
    yield* store.publish(latest);
    const original = yield* store.readPlaybook();
    using db = new Database(disk("index.sqlite"));
    const changed = db.run("UPDATE advisories SET json='broken' WHERE run='a'");
    expect(changed.changes).toBe(1);
    expect(yield* store.readPlaybook()).toEqual(original);
    const key = latest.report.obligations[0]?.evidence[0];
    if (!key) return yield* Effect.fail("Missing proof");
    const index: unknown = JSON.parse(fs.readFileSync(disk("runs", "b", "manifest.json"), "utf8"));
    if (
      !index ||
      typeof index !== "object" ||
      !("block" in index) ||
      typeof index.block !== "string"
    )
      throw Error("Missing block");
    const path = disk("objects", index.block.slice(3));
    fs.writeFileSync(path, "{}");
    expect((yield* store.readPlaybook()).generatedFromRuns).toEqual(["a"]);
  },
);

check("large command keys require the exact input identity on lookup", function* (store) {
  const files = Array.from(Array(1000).keys(), (i) => "src/" + i + ".ts");
  const key = { name: "mechanical.command", version: 1, input: { files } };
  const id = K.queryId(key);
  const memo = { key, value: true, hash: K.fingerprint(true), deps: [] };
  yield* store.cache.replace(id, memo);
  expect(yield* store.cache.load(id, key)).toEqual(memo);
  expect(yield* store.cache.load(id, { ...key, input: { files: [] } })).toBeNull();
  using db = new Database(disk("index.sqlite"));
  expect(db.query("SELECT length(json)<512 AS small FROM memos WHERE id=?").get(id)).toEqual({
    small: 1,
  });
});
