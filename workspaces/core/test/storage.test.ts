import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Deferred, Effect, Fiber, Result, Schema, Scope, Exit } from "effect";
import * as E from "../src/evidence/index.ts";
import * as K from "../src/kernel/index.ts";
import {
  openHistory,
  openStore,
  StorageService,
  storageLayer,
  type Store,
} from "../src/storage/index.ts";

let root: string;
const disk = (...parts: string[]) => join(root, ".tenet", ...parts);
beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-storage-"));
});
afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

function seal(run: string, subject = "a.ts") {
  const identity = { clause: "api#exports", subject, scope: "file" };
  const id = K.fingerprint({ ...identity, cell: "head/head" });
  const obligation: E.Proof["obligation"] = {
    id,
    cell: "head/head",
    ...identity,
    requirement: K.fingerprint("Public exports"),
    target: subject,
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

check("absent history leaves unindexed directories untouched", function* () {
  for (const dir of [root, disk()]) {
    fs.mkdirSync(dir, { recursive: true });
    const history = yield* openHistory(root);
    expect(yield* history.read(null)).toBeNull();
    expect(yield* history.read("R1")).toBeNull();

    expect(fs.readdirSync(dir)).toEqual([]);
  }
});

check("history reads live WAL and checkpointed reports without creating sidecars", function* () {
  const scope = yield* Scope.fork(yield* Effect.scope);
  const store = yield* Scope.provide(openStore(root), scope);
  const first = yield* seal("Z");
  const latest = yield* seal("A", "b.ts");
  yield* store.publish(first);
  const history = yield* openHistory(root);
  expect(yield* history.read(null)).toEqual(first);
  yield* store.publish(latest);
  expect(yield* history.read(null)).toEqual(latest);
  expect((yield* Effect.flip(store.publish(first))).message).toMatch(/already/);
  yield* Scope.close(scope, Exit.void);
  const path = disk("index.sqlite");
  const db = new Database(path);
  db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  fs.rmSync(path + "-shm", { force: true });
  fs.writeFileSync(path + "-wal", "");
  for (const withEmptyWal of [true, false]) {
    if (!withEmptyWal) fs.rmSync(path + "-wal");
    const before = fs.readdirSync(disk());
    expect(yield* history.read("Z")).toEqual(first);
    expect(fs.readdirSync(disk())).toEqual(before);
  }
  expect((yield* history.read(null))?.bytes).toBe(latest.bytes);
  expect(yield* history.read("missing")).toBeNull();
});

check("invalid paths, digests and mismatched proof contents never publish", function* () {
  const store = yield* openStore(root);
  const run = yield* seal("R1");
  for (const id of [".", "..", "../run", "a\\b", ".tmp-x", ""]) {
    expect((yield* Effect.flip(store.read(id))).message).toMatch(/run ID/);
    yield* Effect.flip(store.publish({ ...run, report: { ...run.report, run: id } }));
  }
  for (const digest of ["b3:../a", K.fingerprint("other")] satisfies K.Digest[]) {
    const objects = new Map<K.Digest, K.Json>([[digest, false]]);
    expect((yield* Effect.flip(store.publish({ ...run, objects }))).message).toMatch(/digest/);
  }
  yield* Effect.flip(store.publish({ ...run, bytes: run.bytes + " " }));
  expect(yield* store.read(null)).toBeNull();
  expect(fs.readdirSync(disk("runs"))).toEqual([]);
  expect(fs.readdirSync(disk("objects"))).toEqual([]);
});

check("indexing failure rolls back the run and leaves its ID available for retry", function* () {
  const store = yield* openStore(root);
  using db = new Database(disk("index.sqlite"));
  db.run("CREATE TRIGGER fail BEFORE INSERT ON run_objects BEGIN SELECT RAISE(ABORT, 'fail'); END");
  const run = yield* seal("retry");
  yield* Effect.flip(store.publish(run));
  expect(yield* store.read(null)).toBeNull();
  expect(fs.readdirSync(disk("runs"))).toEqual([]);
  db.run("DROP TRIGGER fail");
  yield* store.publish(run);
  expect(yield* store.read(null)).toEqual(run);
});

check("competing stores cannot replace a published report", function* () {
  const first = yield* openStore(root);
  const second = yield* openStore(root);
  const a = yield* seal("same", "a.ts");
  const b = yield* seal("same", "b.ts");
  const results = yield* Effect.all([first.publish(a), second.publish(b)], {
    mode: "result",
    concurrency: 2,
  });
  expect(results.filter(Result.isSuccess)).toHaveLength(1);
  const winner = Result.isSuccess(results[0]) ? a : b;
  expect(yield* second.read(null)).toEqual(winner);
});

check("indexed reports, manifests and proofs must survive integrity checks", function* () {
  const store = yield* openStore(root);
  const run = yield* seal("R1");
  yield* store.publish(run);
  const history = yield* openHistory(root);
  const files = ["report.json", "manifest.json"].map((name) => disk("runs", "R1", name));
  for (const key of fs.readdirSync(disk("objects"))) files.push(disk("objects", key));
  expect(files).toHaveLength(3);
  for (const file of files) {
    const original = fs.readFileSync(file);
    fs.writeFileSync(file, file.endsWith(".json") ? original.toString() + " " : "{}");
    expect((yield* Effect.flip(history.read(null))).message).toMatch(/integrity/);
    fs.rmSync(file);
    expect((yield* Effect.flip(history.read("R1"))).message).toMatch(/integrity/);
    fs.writeFileSync(file, original);
  }
});

const key = (name: string) => ({ name, version: 1, input: null });
const dependency = (name: string) => ({ key: key(name), hash: K.fingerprint("holds") });

check("memo and reverse edges persist, switch together and roll back together", function* () {
  const scope = yield* Scope.fork(yield* Effect.scope);
  const first = yield* Scope.provide(openStore(root), scope);
  const left = dependency("left");
  const right = dependency("right");
  const id = K.queryId(key("result"));
  const other = K.queryId(key("other"));
  const memo = { ...dependency("result"), value: "holds", deps: [left] };
  yield* first.cache.replace(id, memo);
  yield* first.cache.replace(other, { ...memo, key: key("other") });
  yield* Scope.close(scope, Exit.void);

  const { cache } = yield* openStore(root);
  expect(yield* cache.load(id)).toEqual(memo);
  expect(yield* cache.dependents(K.queryId(left.key))).toEqual([id, other].sort());
  const changed = { ...memo, deps: [right] };
  yield* cache.replace(id, changed);
  expect(yield* cache.dependents(K.queryId(left.key))).toEqual([other]);
  expect(yield* cache.dependents(K.queryId(right.key))).toEqual([id]);

  using db = new Database(disk("index.sqlite"));
  db.run("CREATE TRIGGER fail BEFORE INSERT ON memo_deps BEGIN SELECT RAISE(ABORT, 'fail'); END");
  expect(yield* Effect.flip(cache.replace(id, memo))).toBeInstanceOf(K.QueryPersistenceError);
  expect(yield* cache.load(id)).toEqual(changed);
  expect(yield* cache.dependents(K.queryId(right.key))).toEqual([id]);
  db.query("UPDATE memos SET json = '{' WHERE id = ?").run(id);
  expect(yield* cache.load(id)).toBeNull();
  const checksum = K.fingerprint(["memo-v2", "{}"]);
  db.query("UPDATE memos SET json = '{}', checksum = ? WHERE id = ?").run(checksum, id);
  expect(yield* cache.load(id)).toBeNull();
});

const evaluate = Effect.fnUntraced(function* (inputs: Map<string, string>) {
  const store = yield* openStore(root);
  const runtime = yield* K.createRuntime(store.cache, 2);
  const text = K.decodeSchema(Schema.String);
  const source: K.Query<string, string, K.KernelError> = {
    version: 1,
    input: text,
    output: text,
    name: "source",
    kind: "input",
    evaluate: (...[, name]) => text(inputs.get(name)),
  };
  const query: K.Query<string, string, K.KernelError> = {
    ...source,
    name: "conclusion",
    kind: "derived",
    evaluate: (reader, selector) =>
      Effect.flatMap(reader.get(source, selector), (key) => reader.get(source, key)),
  };
  yield* runtime.register(source);
  return yield* runtime.run(query, "branch");
}, Effect.scoped);

check("warm branch switches agree with cold verification", function* () {
  const inputs = new Map(Object.entries({ branch: "a", a: "holds", b: "holds" }));
  const first = yield* evaluate(inputs);
  expect(first.reused).toBe(false);
  expect((yield* evaluate(inputs)).reused).toBe(true);
  inputs.set("branch", "b");
  expect((yield* evaluate(inputs)).root).toEqual(first.root);
  inputs.set("b", "violated");
  expect((yield* evaluate(inputs)).value).toBe("violated");
  const warm = yield* evaluate(inputs);
  expect(warm.reused).toBe(true);
  const db = new Database(disk("index.sqlite"));
  db.query("UPDATE memos SET json = '{}' WHERE id = ?").run(K.queryId(warm.root.key));
  db.close();
  expect(yield* evaluate(inputs)).toEqual({ ...warm, reused: false });
  expect(yield* evaluate(inputs)).toEqual(warm);
  fs.rmSync(disk(), { recursive: true });
  const cold = yield* evaluate(inputs);
  expect(cold).toEqual({ ...warm, reused: false });
});

check("interrupting a storage layer releases its SQLite handle and session lock", function* () {
  const ready = yield* Deferred.make<Store>();
  const owner = Effect.gen(function* () {
    const store = yield* StorageService;
    yield* store.sessionDirectory("owned");
    yield* Deferred.succeed(ready, store);
    yield* Effect.never;
  }).pipe(Effect.provide(storageLayer(root)));
  const fiber = yield* Effect.forkChild(owner);
  const prior = yield* Deferred.await(ready);
  const next = yield* openStore(root);
  yield* Effect.flip(next.sessionDirectory("owned"));
  yield* Fiber.interrupt(fiber);
  expect((yield* Effect.flip(prior.read(null)))._tag).toBe("StorageSqliteError");
  expect(yield* next.sessionDirectory("owned")).toBe(disk("sessions", "owned"));
});

check("malformed rows cannot steer history, collection or recovery", function* () {
  const store = yield* openStore(root);
  yield* store.publish(yield* seal("row"));
  using db = new Database(disk("index.sqlite"));
  db.run("UPDATE runs SET id = '../outside'");
  expect((yield* Effect.flip(store.read(null)))._tag).toBe("StorageCorruptError");
  expect((yield* Effect.flip(store.gc({ runs: 0, bytes: 0 })))._tag).toBe("StorageCorruptError");
  db.run("INSERT INTO pending_publications VALUES ('bad','.tmp-invalid','x','y','[]',0)");
  expect((yield* Effect.flip(openStore(root)))._tag).toBe("StorageCorruptError");
});

check("offline spans append to one JSONL file across publication", function* () {
  const store = yield* openStore(root);
  yield* Effect.flip(store.createRunSpanSink("../bad"));
  using fetch = spyOn(globalThis, "fetch").mockResolvedValue(new Response());
  const onSpan = yield* store.createRunSpanSink("traced");
  const layer = K.makeObservabilityLayer({ serviceName: "tenet", serviceVersion: "test", onSpan });
  const run = yield* seal("traced");
  yield* Effect.gen(function* () {
    yield* Effect.withSpan(Effect.void, "before");
    yield* store.publish(run);
    yield* store.read("traced");
  }).pipe(Effect.provide(layer));
  expect(fetch).not.toHaveBeenCalled();
  const raw = fs.readFileSync(disk("runs", "traced", "traces.jsonl"), "utf8");
  const decode = Schema.decodeUnknownSync(Schema.fromJsonString(K.SpanRecord));
  const spans = raw
    .trimEnd()
    .split("\n")
    .map((line) => decode(line));
  expect(spans.map(K.encodeSpanLine).join("")).toBe(raw);
  const names = spans.map((span) => span.name);
  expect(names[0]).toBe("before");
  expect(names).toContain("tenet.storage.publish");
  expect(names.at(-1)).toBe("tenet.storage.read");
});
