import { Database } from "bun:sqlite";
import { afterEach, beforeEach, expect, spyOn, test } from "bun:test";
import { Effect, Exit, Result, Scope } from "effect";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import * as C from "../src/contracts/index.ts";
import * as E from "../src/evidence/index.ts";
import { fingerprint } from "../src/kernel/index.ts";
import { execute, SandboxLive } from "../src/mechanical/index.ts";
import { analyzers } from "../src/packs/index.ts";
import { openHistory, openStore, type StorageError } from "../src/storage/index.ts";

let root: string;
const disk = (...parts: string[]) => join(root, ".tenet", ...parts);

beforeEach(() => {
  root = fs.mkdtempSync(join(tmpdir(), "tenet-sessions-"));
});

afterEach(() => {
  fs.rmSync(root, { recursive: true, force: true });
});

type Scenario = Generator<Effect.Effect<unknown, unknown, Scope.Scope>, void, never>;
function check(name: string, body: () => Scenario) {
  test(name, () => Effect.runPromise(Effect.scoped(Effect.gen(body))));
}

function* owner() {
  const scope = yield* Scope.fork(yield* Effect.scope);
  const store = yield* Scope.provide(openStore(root), scope);
  return { store, close: Scope.close(scope, Exit.void) };
}

function* rejects(work: Effect.Effect<unknown, StorageError, Scope.Scope>, message?: RegExp) {
  const error = yield* Effect.flip(work);
  expect(error).toBeInstanceOf(Error);
  if (message) expect(error.message).toMatch(message);
}

function sealed(id: string) {
  const item = obligation("exports");
  const inventory: C.Inventory = {
    basePolicy: fingerprint("policy"),
    policy: fingerprint("policy"),
    baseSnapshot: fingerprint("snapshot"),
    snapshot: fingerprint("snapshot"),
    mode: "full",
    scope: "changed",
    items: [item],
    emptyReason: null,
  };
  const value = { id: item.id, support: "exports", gap: null, failures: [] };
  const key = { name: "exports", version: 1, input: item.id };
  const trace = { value, root: { key, hash: fingerprint(value) }, deps: [], reused: false };
  const proof = { obligation: item, verifier: "embedded:exports", trace };
  const result = { id: item.id, outcome: "holds", proof } as const;
  return E.seal(id, inventory, [result], { total_ms: 1 }, "finished");
}

check(
  "restart restores staging and corrupt runs, indexes complete runs and keeps proof under pressure",
  function* () {
    const store = yield* openStore(root);
    const active = yield* store.sessionDirectory("R1");
    fs.writeFileSync(join(active, "events.jsonl"), "pending");
    const run = yield* sealed("R1");
    const rename = fs.renameSync;
    const capture = spyOn(fs, "renameSync").mockImplementation((from, to) => {
      rename(from, to);
      if (from === active) fs.cpSync(disk(), join(root, "stage/.tenet"), { recursive: true });
      if (to === disk("runs", "R1"))
        fs.cpSync(disk(), join(root, "run/.tenet"), { recursive: true });
    });
    yield* store.publish(run).pipe(Effect.ensuring(Effect.sync(() => capture.mockRestore())));
    fs.cpSync(join(root, "run"), join(root, "bad"), { recursive: true });
    fs.writeFileSync(join(root, "bad/.tenet/runs/R1/report.json"), "{}");
    for (const name of ["stage", "bad"]) {
      const recovered = yield* openStore(join(root, name));
      const path = yield* recovered.sessionDirectory("R1");
      expect(fs.readFileSync(join(path, "events.jsonl"), "utf8")).toBe("pending");
      yield* recovered.publish(yield* sealed("R1"));
    }
    const recovered = yield* openStore(join(root, "run"));
    const history = yield* openHistory(join(root, "run"));
    expect(yield* history.read("R1")).toEqual(yield* sealed("R1"));
    yield* recovered.gc({ runs: 50, bytes: 1 });
    expect(yield* history.read("R1")).toEqual(yield* sealed("R1"));
    expect(yield* history.sessionPath("R1")).toBeNull();
  },
);

check("only one store can write or publish an active session until its owner closes", function* () {
  const { store: first, close } = yield* owner();
  const second = yield* openStore(root);
  const path = yield* first.sessionDirectory("R1");
  expect(path).toBe(disk("sessions", "R1"));
  fs.writeFileSync(join(path, "events.jsonl"), "pending");
  yield* rejects(second.sessionDirectory("R1"));
  yield* rejects(second.publish(yield* sealed("R1")));
  yield* close;
  expect(yield* second.sessionDirectory("R1")).toBe(path);
  expect(fs.readFileSync(join(path, "events.jsonl"), "utf8")).toBe("pending");
  yield* second.publish(yield* sealed("R1"));
  yield* rejects(second.sessionDirectory("R1"), /already/);
  yield* second.gc({ runs: 0, bytes: 0 });
  yield* rejects(second.sessionDirectory("R1"), /already/);
});

check("session paths reject traversal, staging IDs and symlinked ancestors", function* () {
  const { store, close } = yield* owner();
  for (const id of ["", ".", "..", "../x", "a/b", "a\\b", ".tmp-x", "bad\0id"]) {
    yield* rejects(store.sessionDirectory(id), /run ID/);
    expect(yield* store.sessionPath(id)).toBeNull();
  }
  const outside = join(root, "outside");
  fs.mkdirSync(outside);
  fs.symlinkSync(outside, disk("sessions"));
  yield* rejects(store.sessionDirectory("R1"));
  expect(fs.readdirSync(outside)).toEqual([]);
  fs.unlinkSync(disk("sessions"));
  fs.mkdirSync(disk("sessions"));
  fs.symlinkSync(outside, disk("sessions", "R1"));
  yield* rejects(store.sessionDirectory("R1"));
  yield* rejects(store.publish(yield* sealed("R1")));
  expect(fs.readdirSync(disk("runs"))).toEqual([]);
  yield* close;
  fs.renameSync(disk(), join(root, "original"));
  fs.symlinkSync(outside, disk());
  yield* rejects(openStore(root));
  expect(fs.readdirSync(outside)).toEqual([]);
});

check("history exposes only indexed, real Pi directories without creating files", function* () {
  const empty = yield* openHistory(root);
  expect(yield* empty.sessionPath("R1")).toBeNull();
  expect(fs.readdirSync(root)).toEqual([]);
  const { store, close } = yield* owner();
  const active = yield* store.sessionDirectory("R1");
  const inode = fs.statSync(active).ino;
  fs.writeFileSync(join(active, "events.jsonl"), "done");
  const path = disk("runs", "R1", "pi");
  const history = yield* openHistory(root);
  expect(yield* history.sessionPath("R1")).toBeNull();
  yield* store.publish(yield* sealed("R1"));
  expect(fs.existsSync(active)).toBe(false);
  expect(yield* history.sessionPath("R1")).toBe(path);
  expect(fs.statSync(path).ino).toBe(inode);
  yield* store.publish(yield* sealed("R2"));
  expect(yield* history.sessionPath("R2")).toBeNull();
  yield* close;
  const index = disk("index.sqlite");
  const db = new Database(index);
  db.run("PRAGMA wal_checkpoint(TRUNCATE)");
  db.close();
  for (const suffix of ["-wal", "-shm"]) fs.rmSync(index + suffix, { force: true });
  fs.mkdirSync(disk("runs", "fake", "pi"), { recursive: true });
  const before = fs.readdirSync(disk(), { recursive: true }).sort();
  expect(yield* history.sessionPath("R1")).toBe(path);
  expect(yield* history.sessionPath("fake")).toBeNull();
  expect(fs.readdirSync(disk(), { recursive: true }).sort()).toEqual(before);
  expect(fs.readFileSync(join(path, "events.jsonl"), "utf8")).toBe("done");
  fs.renameSync(path, join(root, "moved"));
  fs.symlinkSync(join(root, "moved"), path);
  const linked = yield* Effect.result(history.sessionPath("R1"));
  expect(linked).toMatchObject({ _tag: "Failure", failure: { _tag: "StorageCorruptError" } });
  expect(Result.getOrNull(linked)).toBeNull();
});

check("the session moves into staging and returns intact if the final rename fails", function* () {
  const store = yield* openStore(root);
  const active = yield* store.sessionDirectory("retry");
  fs.writeFileSync(join(active, "events.jsonl"), "pending");
  const rename = fs.renameSync;
  using failing = spyOn(fs, "renameSync").mockImplementation((from, to) => {
    if (to !== disk("runs", "retry")) return rename(from, to);
    const staged = join(String(from), "pi", "events.jsonl");
    expect(fs.readFileSync(staged, "utf8")).toBe("pending");
    expect(fs.existsSync(active)).toBe(false);
    throw new Error("Final rename failed");
  });
  yield* rejects(store.publish(yield* sealed("retry")), /Final rename failed/);
  expect(failing).toHaveBeenCalled();
  expect(fs.readdirSync(disk("runs"))).toEqual([]);
  expect(fs.readFileSync(join(active, "events.jsonl"), "utf8")).toBe("pending");
});

check("a failed SQLite commit restores the complete session for retry", function* () {
  const store = yield* openStore(root);
  const active = yield* store.sessionDirectory("retry");
  const file = join(active, "events.jsonl");
  fs.writeFileSync(file, "pending");
  using db = new Database(disk("index.sqlite"));
  db.run("CREATE TABLE guard(id TEXT REFERENCES runs(id) DEFERRABLE INITIALLY DEFERRED)");
  db.run(
    "CREATE TRIGGER fail AFTER INSERT ON runs BEGIN INSERT INTO guard VALUES ('missing'); END",
  );
  yield* rejects(store.publish(yield* sealed("retry")));
  expect(fs.readdirSync(disk("runs"))).toEqual([]);
  expect(fs.readFileSync(file, "utf8")).toBe("pending");
  expect(yield* store.read("retry")).toBeNull();
  db.run("DROP TRIGGER fail");
  yield* store.publish(yield* sealed("retry"));
  expect(fs.readFileSync(disk("runs", "retry", "pi", "events.jsonl"), "utf8")).toBe("pending");
});

check("GC charges nested session files exactly and never removes an active session", function* () {
  const store = yield* openStore(root);
  const active = yield* store.sessionDirectory("active");
  fs.writeFileSync(join(active, "events.jsonl"), "live");
  const old = yield* store.sessionDirectory("old");
  fs.mkdirSync(join(old, "children"));
  fs.writeFileSync(join(old, "children", "events.jsonl"), "child");
  fs.writeFileSync(join(old, "events.jsonl"), "parent");
  fs.symlinkSync(active, join(old, "link"));
  yield* store.publish(yield* sealed("old"));
  yield* store.publish(yield* sealed("new"));
  let bytes = Buffer.byteLength("childparent");
  for (const name of fs.readdirSync(disk())) {
    const info = fs.lstatSync(disk(name));
    if (info.isFile()) bytes += info.size;
  }
  for (const id of ["old", "new"]) {
    for (const name of ["manifest.json", "report.json"]) {
      bytes += fs.statSync(disk("runs", id, name)).size;
    }
  }
  for (const file of fs.readdirSync(disk("objects")))
    bytes += fs.statSync(disk("objects", file)).size;
  yield* store.gc({ runs: 2, bytes });
  expect(yield* store.sessionPath("old")).toBe(disk("runs", "old", "pi"));
  using reader = new Database(disk("index.sqlite"), { readonly: true });
  reader.run("BEGIN");
  reader.query("SELECT id FROM runs").all();
  yield* store.gc({ runs: 2, bytes: bytes - 1 });
  const history = yield* openHistory(root);
  expect(yield* history.sessionPath("old")).toBeNull();
  expect(fs.existsSync(disk("runs", "old", "pi"))).toBe(true);
  reader.run("COMMIT");
  yield* store.gc({ runs: 2, bytes: bytes - 1 });
  expect(fs.existsSync(disk("runs", "old"))).toBe(false);
  expect(yield* store.read("new")).toEqual(yield* sealed("new"));
  yield* store.gc({ runs: 0, bytes: 0 });
  expect(fs.readFileSync(join(active, "events.jsonl"), "utf8")).toBe("live");
});

function obligation(clause: string): C.Obligation {
  const identity = { subject: "a.ts", scope: "file", clause };
  return {
    ...identity,
    cell: "head/head",
    target: "a.ts",
    binding: { kind: "embedded", rule: clause },
    requirement: fingerprint(clause),
    id: fingerprint({ ...identity, cell: "head/head" }),
  };
}

check("mechanical streams each full assessment before starting the next check", function* () {
  const project = yield* C.openProject({ root, base: null, cache: null, overlay: [] }, []);
  const native: C.Binding = { kind: "native", tool: "tsc" };
  const items = [
    obligation("first"),
    obligation("second"),
    { ...obligation("third"), binding: native },
    { ...obligation("fourth"), binding: native },
  ];
  const inventory = { ...(yield* C.compile(project, "all", "mechanical")), items };
  const streamed: E.ObligationAssessment[] = [];
  const seen: number[] = [];
  const result = yield* execute({
    project,
    inventory,
    limits: { ms: 3000, bytes: 4096, memory: 512 * 1024 ** 2, processes: 32, scratch: 1024 ** 2 },
    emit: () => Effect.void,
    onAssessment: (assessment) => Effect.sync(() => void streamed.push(assessment)),
    analyzers: {
      ...analyzers,
      inspect(...[, { id, clause }]) {
        seen.push(streamed.length);
        if (clause === "second") return Effect.fail(new Error("Unavailable"));
        return Effect.succeed({ id, support: clause, failures: [], gap: null });
      },
      plan() {
        seen.push(streamed.length);
        const argv: C.Argv = ["tenet-missing-tool-test"];
        return Effect.succeed({ argv, cwd: "", files: [] });
      },
    },
  }).pipe(Effect.provide(SandboxLive));
  expect(seen).toEqual([0, 1, 2, 2]);
  expect(streamed.map((entry) => entry.id)).toEqual(items.map((item) => item.id));
  expect(streamed[0]?.outcome).toBe("holds");
  expect(streamed.slice(1).every((entry) => entry.outcome === "unverified")).toBe(true);
  expect(result.results).toEqual(streamed);
});
