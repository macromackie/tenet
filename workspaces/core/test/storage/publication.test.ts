import { scoped } from "../fixture.ts";
import { test, expect, spyOn } from "bun:test";
import { Effect, Layer, Schema } from "effect";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import * as fs from "node:fs";
import { RunStore, type Lease, type Publication, problem, bytes } from "../../src/check/index.ts";
import { Digest, fingerprint, hashBytes } from "../../src/snapshot/index.ts";
import { check, fixture, budget } from "../check/driver.ts";
import { open, one, type Store } from "../../src/storage/sqlite.ts";
import { openHistory } from "../../src/storage/index.ts";
import * as publication from "../../src/storage/publication.ts";
import { load } from "../../src/storage/report.ts";
import { io } from "../../src/storage/errors.ts";
import { put, get, references } from "../../src/storage/objects.ts";
import { service } from "../../src/storage/runs.ts";
import { locations } from "../../src/storage/sessions.ts";
const key = fingerprint("receipt");
function die(step: string) {
  if (process.env.TENET_FIXTURE_BOUNDARY === step) process.kill(process.pid, "SIGKILL");
}
function interrupt(s: Store, l: Lease, p: Publication) {
  const item = publication.intent({ store: s, lease: l, value: p });
  if (process.env.TENET_FIXTURE_BOUNDARY === "lost") fs.unlinkSync(join(l.directory, "log.jsonl"));
  die("lost");
  die("intent");
  publication.writeStage(item);
  die("files");
  publication.moveJournal(item);
  die("pi");
  publication.install(item);
  die("rename");
  const data = load({
    dir: locations(s, l.id).final,
    manifest: item.files.data.manifest,
    report: item.files.data.seal.report,
  });
  die("sql");
  publication.visible({ store: s, id: l.id, epoch: l.epoch, data });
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
              yield* store.rememberProbes([{ target: key, object, hit: false }]);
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
async function kill(root: string, boundary: string) {
  const child = Bun.spawn(
    [process.execPath, "--no-env-file", "test", import.meta.path, "-t", "terminate fixture writer"],
    {
      env: { ...process.env, TENET_FIXTURE_ROOT: root, TENET_FIXTURE_BOUNDARY: boundary },
      stdout: "ignore",
      stderr: "pipe",
      timeout: 15000,
    },
  );
  const errors = await new Response(child.stderr).text();
  await child.exited;
  expect(child.signalCode, errors).toBe("SIGKILL");
}
const inspect = Effect.fnUntraced(function* (path: string, step: string) {
  const reader = yield* openHistory(path);
  const state = yield* open(path);
  expect(state.db.query("SELECT * FROM pending").get()).toBeNull();
  expect(state.db.query("SELECT count(*) AS n FROM runs").get()).toEqual({ n: 1 });
  if (["receipt", "lost", "intent", "files"].includes(step)) {
    expect(yield* reader.latest()).toBeNull();
    const row = one(
      state,
      Schema.Struct({ identity: Digest, started: Schema.Natural, deadline: Schema.Natural }),
      "SELECT * FROM runs WHERE state='abandoned'",
    );
    assert(row, "Lost run");
    const store = service(state);
    const lease = yield* store.acquire(row.identity, false, budget(100));
    assert(!("joined" in lease), "Unexpected publication");
    expect(lease).toMatchObject({
      run: "R1",
      resumed: true,
      deadlineMs: row.deadline,
      startedMs: row.started,
    });
    expect(fs.readFileSync(join(lease.directory, "log.jsonl"), "utf8")).toContain("content");
    for (const id of references({ store: state, run: lease.id }))
      expect(hashBytes(yield* store.get(id))).toBe(id);
    if (step === "receipt") {
      const receipt = (yield* store.lookupProbes([key])).get(key);
      assert(receipt, "Lost receipt");
      expect(hashBytes(yield* store.get(receipt))).toBe(receipt);
    }
  } else {
    expect(yield* reader.latest()).toBe("R1");
    const a = yield* reader.read("R1");
    const { active, final } = locations(state, a.report.id);
    expect(fs.existsSync(active + ".objects.log")).toBeFalse();
    expect(fs.existsSync(join(final, "objects.pack"))).toBeTrue();
    expect(a.report.exit).toBe(1);
    expect(a.report.spend.requests).toBe(1);
    expect(a.links.map((l) => l.call)).toEqual(["a", "b"]);
  }
});
for (const step of ["receipt", "lost", "intent", "files", "pi", "rename", "sql", "published"])
  test.concurrent("restart twice after death at " + step, async () => {
    using repo = fixture();
    await kill(repo.root, step);
    if (["receipt", "lost", "intent", "files"].includes(step)) {
      const log = await scoped(function* () {
        const s = yield* open(repo.root);
        const row = one(s, Schema.Struct({ id: Schema.String }), "SELECT id FROM runs");
        assert(row, "Missing writer");
        return locations(s, row.id).active + ".objects.log";
      });
      const size = fs.statSync(log).size;
      fs.appendFileSync(log, fs.readFileSync(log).subarray(0, 45));
      await Effect.runPromise(Effect.scoped(inspect(repo.root, step)));
      expect(fs.statSync(log).size).toBe(size);
    } else await Effect.runPromise(Effect.scoped(inspect(repo.root, step)));
    await Effect.runPromise(Effect.scoped(inspect(repo.root, step)));
  });

test("putMany commits one ordered batch and rolls back both the log and references", async () => {
  using repo = fixture();
  await scoped(function* () {
    const s = yield* open(repo.root);
    const store = service(s);
    const lease = yield* store.acquire(key, false, budget(30000));
    assert(!("joined" in lease) && store.putMany);
    const items = ["one", "two", "one"].map((text) => Buffer.from(text));
    s.db.exec(`CREATE TEMP TRIGGER fail_batch BEFORE INSERT ON run_objects
      WHEN NEW.digest='${hashBytes(Buffer.from("two"))}' BEGIN SELECT RAISE(ABORT, 'stop batch'); END`);
    expect((yield* Effect.flip(store.putMany(items))).message).toContain("stop batch");
    expect(references({ store: s, run: lease.id })).toEqual([]);
    expect(s.db.query("SELECT * FROM objects").all()).toEqual([]);
    expect(s.log?.records.size).toBe(0);
    s.db.exec("DROP TRIGGER fail_batch");
    const transaction = spyOn(s.db, "transaction");
    const result = yield* store.putMany(items);
    expect(transaction).toHaveBeenCalledTimes(1);
    transaction.mockRestore();
    expect(result).toEqual(yield* Effect.forEach(items, store.put));
    expect(result).toEqual(items.map(hashBytes));
    expect(references({ store: s, run: lease.id })).toEqual([...new Set(result)].sort());
  });
});

type Publisher = (
  s: Store,
  lease: Lease,
  value: Publication,
) => ReturnType<typeof RunStore.Service.publish>;
function publishing(root: string, publish: Publisher) {
  return Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const s = yield* open(root);
      return { ...service(s), publish: (l: Lease, p: Publication) => publish(s, l, p) };
    }),
  );
}

test("live publication reuses a byte-matched plan and verified origin without reopening its pack", async () => {
  using repo = fixture();
  const layer = publishing(repo.root, (s, l, p) =>
    Effect.gen(function* () {
      const verified = s.verified;
      assert(verified);
      const lookup = spyOn(verified, "plan");
      const { archiveLoads, originChecks } = verified;
      const { objects } = verified.reader;
      const report = yield* service(s).publish(l, p);
      expect(lookup.mock.results[0]?.value).toMatchObject({ id: report.plan });
      lookup.mockRestore();
      expect(verified.archiveLoads).toBe(archiveLoads);
      expect(verified.originChecks - originChecks).toBe(p.origins.length);
      expect(verified.reader.objects).toBe(objects);
      return report;
    }),
  );
  const first = await Effect.runPromise(check(repo.root, { calls: 0 }, layer));
  const second = await Effect.runPromise(check(repo.root, { calls: 0 }, layer));
  expect(second.replayedFrom).toBe(first.run);
  expect(second.spend.requests).toBe(0);
  expect(second.claims[0]?.origin?.run).toBe(first.run);
});

function flipByte(file: string) {
  const raw = fs.readFileSync(file);
  raw.writeUInt8(raw.readUInt8(0) ^ 1, 0);
  fs.writeFileSync(file, raw);
}

function changePlan(s: Store, p: Publication) {
  const raw = get({ store: s, id: p.plan });
  const changed = Buffer.from(raw.toString().replace('"gaps":[]', '"gaps":["changed"]'));
  expect(raw.equals(changed)).toBeFalse();
  expect(s.verified?.plan(p.plan, changed)).toBeUndefined();
  return { ...p, plan: put({ store: s, data: changed }) };
}

function tamperStage(target: string, stage: string) {
  if (target === "staged manifest") flipByte(join(stage, "manifest.json"));
  if (target === "staged report") flipByte(join(stage, "report.json"));
  if (target === "frame") flipByte(join(stage, "objects.pack"));
  if (target === "journal") flipByte(join(stage, "pi/log.jsonl"));
}

function tamper(target: string, prior: string): Publisher {
  return (s, l, p) =>
    io(() => {
      const { stage, final } = locations(s, l.id);
      const origin = locations(s, prior).final;
      const value = target === "plan" ? changePlan(s, p) : p;
      const item = publication.intent({ store: s, lease: l, value });
      if (target === "object log") flipByte(l.directory + ".objects.log");
      publication.writeStage(item);
      publication.moveJournal(item);
      tamperStage(target, stage);
      if (target === "origin") flipByte(join(origin, "manifest.json"));
      const installed = publication.install(item);
      if (target === "identity")
        s.db.query("UPDATE runs SET identity=? WHERE id=?").run(key, prior);
      if (target === "origin pack") flipByte(join(origin, "objects.pack"));
      if (target === "moved manifest") flipByte(join(final, "manifest.json"));
      if (target === "report") flipByte(join(final, "report.json"));
      if (target === "moved pack") flipByte(join(final, "objects.pack"));
      if (target === "moved journal") flipByte(join(final, "pi/log.jsonl"));
      const { id, epoch } = l;
      return publication.visible({ store: s, id, epoch, data: installed.data, installed });
    });
}
for (const [target, error] of [
  ["staged manifest", /Corrupted record/],
  ["staged report", /Corrupted record/],
  ["moved manifest", /Corrupted record/],
  ["frame", /Corrupt pack frame/],
  ["object log", /Changed object log/],
  ["plan", /Invalid checklist plan/],
  ["journal", /Changed moved journal/],
  ["origin", /Changed archive object/],
  ["identity", /Run mismatch/],
  ["origin pack", /Changed archive object/],
  ["report", /Corrupted record/],
  ["moved pack", /Changed moved pack/],
  ["moved journal", /Changed moved journal/],
] as const)
  test.concurrent("publication rejects a changed " + target, async () => {
    using repo = fixture();
    const first = await repo.run();
    const layer = publishing(repo.root, tamper(target, first.id));
    const fresh = target.endsWith("journal");
    const failure = await Effect.runPromise(
      Effect.flip(check(repo.root, { calls: 0, fresh }, layer)),
    );
    expect(failure.message).toMatch(error);
    await scoped(function* () {
      const s = yield* open(repo.root);
      expect(yield* service(s).latest()).toBe("R1");
      expect(s.db.query("SELECT state FROM runs WHERE seq=2").get()).toEqual({
        state: "publishing",
      });
    });
  });
