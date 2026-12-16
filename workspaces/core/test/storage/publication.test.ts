import { test, expect } from "bun:test";
import { Effect, Layer, Schema } from "effect";
import { join } from "node:path";
import { readFileSync, writeFileSync, statSync } from "node:fs";
import { RunStore, type Lease, type Publication, problem, bytes } from "../../src/check/index.ts";
import { Digest, fingerprint } from "../../src/snapshot/index.ts";
import { check, fixture, budget } from "../check/driver.ts";
import { open, one, type Store } from "../../src/storage/sqlite.ts";
import { openHistory, rebuildHistory } from "../../src/storage/index.ts";
import {
  intent,
  writeStage,
  moveJournal,
  install,
  visible,
} from "../../src/storage/publication.ts";
import { load } from "../../src/storage/report.ts";
import { service } from "../../src/storage/runs.ts";
import { locations } from "../../src/storage/sessions.ts";
const key = fingerprint("receipt");
function die(step: string) {
  if (process.env.TENET_FIXTURE_BOUNDARY === step) process.kill(process.pid, "SIGKILL");
}
function interrupt(s: Store, l: Lease, p: Publication) {
  const item = intent(s, l, p);
  die("intent");
  writeStage(s, l, item);
  die("files");
  moveJournal(s, l);
  die("pi");
  install(s, l, item);
  die("rename");
  const data = load(locations(s, l.id).final, item.manifest, item.m.report);
  die("sql");
  visible(s, l.id, l.epoch, data);
  die("published");
}
const root = process.env.TENET_FIXTURE_ROOT;
if (root && process.env.TENET_FIXTURE_BOUNDARY)
  test("terminate fixture writer", async () => {
    const layer = Layer.effect(
      RunStore,
      Effect.gen(function* () {
        const s = yield* open(root);
        const store = service(s);
        return {
          ...store,
          publish: Effect.fnUntraced(function* (l: Lease, p: Publication) {
            if (process.env.TENET_FIXTURE_BOUNDARY === "receipt") {
              const object = yield* store.put(
                bytes({
                  schema: "tenet.probe/2",
                  key,
                  adapter: "test",
                  version: "1",
                  implementation: key,
                  identity: "test",
                  inputs: key,
                  targets: ["a"],
                  covered: ["a"],
                  exit: null,
                  result: "pass",
                  diagnostics: [],
                  gaps: [],
                  stdout: null,
                  stderr: null,
                }),
              );
              yield* store.rememberProbe(key, object);
              die("receipt");
            }
            interrupt(s, l, p);
            return yield* problem("Unexpected boundary");
          }),
        };
      }),
    );
    await Effect.runPromise(check(root, { calls: 0, red: true }, layer));
  });
function kill(root: string, boundary: string) {
  const child = Bun.spawnSync(
    [process.execPath, "--no-env-file", "test", import.meta.path, "-t", "terminate fixture writer"],
    { env: { ...process.env, TENET_FIXTURE_ROOT: root, TENET_FIXTURE_BOUNDARY: boundary } },
  );
  expect(child.signalCode, child.stderr.toString()).toBe("SIGKILL");
}
const inspect = Effect.fnUntraced(function* (path: string, step: string) {
  const reader = yield* openHistory(path);
  const state = yield* open(path);
  expect(state.db.query("SELECT * FROM pending").get()).toBeNull();
  expect(state.db.query("SELECT count(*) AS n FROM runs").get()).toEqual({ n: 1 });
  if (["receipt", "intent", "files"].includes(step)) {
    expect(yield* reader.latest()).toBeNull();
    const row = one(
      state,
      Schema.Struct({ identity: Digest, started: Schema.Natural, deadline: Schema.Natural }),
      "SELECT * FROM runs WHERE state='abandoned'",
    );
    if (!row) throw Error("Lost run");
    const store = service(state);
    const lease = yield* store.acquire(row.identity, false, budget(100));
    if ("joined" in lease) throw Error("Unexpected publication");
    expect(lease).toMatchObject({
      run: "R1",
      resumed: true,
      deadlineMs: row.deadline,
      startedMs: row.started,
    });
    expect(readFileSync(join(lease.directory, "log.jsonl"), "utf8")).toContain("content");
    if (step === "receipt") expect(yield* store.lookupProbe(key)).not.toBeNull();
  } else {
    expect(yield* reader.latest()).toBe("R1");
    const a = yield* reader.read("R1");
    expect(a.report.exit).toBe(1);
    expect(a.report.spend.requests).toBe(1);
    expect(a.links.map((l) => l.call)).toEqual(["a", "b"]);
  }
});
for (const step of ["receipt", "intent", "files", "pi", "rename", "sql", "published"])
  test("restart twice after death at " + step, async () => {
    using repo = fixture();
    kill(repo.root, step);
    for (let i = 0; i < 2; i++) await Effect.runPromise(Effect.scoped(inspect(repo.root, step)));
  });
test("offline entry rebuild requires a matching scanner and preserves both tool calls", async () => {
  using repo = fixture();
  await Effect.runPromise(check(repo.root, { calls: 0, red: true }));
  await Effect.runPromise(
    Effect.scoped(
      Effect.gen(function* () {
        const s = yield* open(repo.root);
        const history = yield* openHistory(repo.root);
        const archive = yield* history.read("R1");
        expect((yield* history.resolve("R1/F1")).finding).toBe("F1");
        expect((yield* history.resolve("mail#send")).run).toBe("R1");
        s.db.exec("DELETE FROM entries");
        expect((yield* Effect.result(rebuildHistory(repo.root, "R1")))._tag).toBe("Failure");
        const forged = archive.links.map((l) => ({ ...l, task: 99, call: "foreign" }));
        const refused = yield* Effect.result(
          rebuildHistory(repo.root, "R1", () => Effect.succeed(forged)),
        );
        expect(refused._tag).toBe("Failure");
        yield* rebuildHistory(repo.root, "R1", () => Effect.succeed(archive.links));
        expect(s.db.query("SELECT call FROM entry_calls ORDER BY ordinal").all()).toEqual([
          { call: "a" },
          { call: "b" },
        ]);
        const copy = yield* history.copy(archive);
        if (!copy || !archive.pi) throw Error("Missing archive");
        const original = join(archive.pi, "log.jsonl");
        const raw = readFileSync(original);
        writeFileSync(join(copy, "log.jsonl"), "changed");
        expect(readFileSync(original)).toEqual(raw);
        expect(statSync(original).mode & 0o777).toBe(0o600);
      }),
    ),
  );
});
for (const target of ["object", "links", "report", "session"])
  test("corrupt " + target + " cannot be served", async () => {
    using repo = fixture();
    const report = await Effect.runPromise(check(repo.root, { calls: 0 }));
    await Effect.runPromise(
      Effect.scoped(
        Effect.gen(function* () {
          const history = yield* openHistory(repo.root);
          const a = yield* history.read("R1");
          const base = join(repo.root, ".tenet/v2");
          const files: Record<string, string> = {
            object: join(base, "objects", a.seal.document.slice(3)),
            links: join(base, "objects", a.seal.entries.slice(3)),
            report: join(base, "runs", report.id, "report.json"),
            session: join(base, "runs", report.id, "pi/log.jsonl"),
          };
          const file = files[target];
          if (!file) throw Error("missing file");
          writeFileSync(file, "tampered");
          expect((yield* Effect.result(history.read("R1")))._tag).toBe("Failure");
        }),
      ),
    );
  });
