import { expect, spyOn, test } from "bun:test";
import { Effect, Layer } from "effect";
import { strict as assert } from "node:assert";
import * as fs from "node:fs";
import { join } from "node:path";
import { bytes, RunStore, type Lease, type Publication } from "../../src/check/index.ts";
import { fingerprint, hashBytes, type Digest } from "../../src/snapshot/index.ts";
import { fastTestIO } from "../../src/storage/files.ts";
import { openHistory } from "../../src/storage/index.ts";
import { flushObjects, get, put, references } from "../../src/storage/objects.ts";
import {
  install,
  intent,
  moveJournal,
  publish,
  visible,
  writeStage,
} from "../../src/storage/publication.ts";
import { load } from "../../src/storage/report.ts";
import { service } from "../../src/storage/runs.ts";
import { locations } from "../../src/storage/sessions.ts";
import { open, type Store } from "../../src/storage/sqlite.ts";
import { budget, check, fixture } from "../check/driver.ts";
import { scenario, scoped } from "../fixture.ts";

function trackFsyncs(prefix: string) {
  const fds = new Map<number, string>();
  const paths: string[] = [];
  const origOpen = fs.openSync;
  const origClose = fs.closeSync;
  const origSync = fs.fsyncSync;
  const openSpy = spyOn(fs, "openSync");
  const closeSpy = spyOn(fs, "closeSync");
  const syncSpy = spyOn(fs, "fsyncSync");
  openSpy.mockImplementation((...args) => {
    const fd = origOpen(...args);
    const target = String(args[0]);
    if (target.startsWith(prefix)) fds.set(fd, target);
    return fd;
  });
  closeSpy.mockImplementation((fd) => {
    fds.delete(fd);
    return origClose(fd);
  });
  syncSpy.mockImplementation((fd) => {
    const target = fds.get(fd);
    if (target) paths.push(target);
    return origSync(fd);
  });
  return {
    paths,
    [Symbol.dispose]() {
      openSpy.mockRestore();
      closeSpy.mockRestore();
      syncSpy.mockRestore();
    },
  };
}

function probeReceipt(key: Digest) {
  return bytes({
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
  });
}

function syncState(s: Store) {
  return { pending: Number(s.log?.dirty), fsyncs: s.verified?.fsyncs ?? 0 };
}

function checkObjects(s: Store, pairs: readonly [Digest, Buffer][]) {
  for (const [digest, payload] of pairs) expect(get({ store: s, id: digest })).toEqual(payload);
}

scenario("batch put syncs one log and its directory only at the first flush", function* (repo) {
  const s = yield* open(repo.root);
  const store = service(s);
  if (store.beginCheck) yield* store.beginCheck();
  const lease = yield* store.acquire(fingerprint("batch-flush"), false, budget(30000));
  assert(!("joined" in lease), "Unexpected join");
  using tracker = trackFsyncs(s.base);
  const count = 40;
  const pairs: [Digest, Buffer][] = [];
  for (let i = 0; i < count; i++) {
    const data = Buffer.from("payload-" + i + "-" + "x".repeat(64));
    pairs.push([put({ store: s, data }), data]);
  }
  const log = lease.directory + ".objects.log";
  const size = fs.statSync(log).size;
  for (const [digest, bytes] of pairs) expect(put({ store: s, data: bytes })).toBe(digest);
  expect(fs.statSync(log).size).toBe(size);
  expect(fs.readdirSync(lease.directory)).toEqual([]);
  expect(tracker.paths).toEqual([]);
  expect(flushObjects(s)).toBe(2);
  expect(flushObjects(s)).toBe(0);
  put({ store: s, data: Buffer.from("another") });
  expect(flushObjects(s)).toBe(1);
  if (!fastTestIO()) expect(tracker.paths).toEqual([log, join(s.base, "sessions"), log]);
  checkObjects(s, pairs);
});

scenario("rememberProbes and packet flush pending objects before SQLite commit", function* (repo) {
  const s = yield* open(repo.root);
  const store = service(s);
  assert(store.beginCheck && store.packet, "Missing store hooks");
  yield* store.beginCheck();
  const lease = yield* store.acquire(fingerprint("durable-meta"), false, budget(30000));
  assert(!("joined" in lease), "Unexpected join");
  const key = fingerprint("probe-key");
  const receipt = yield* store.put(probeReceipt(key));
  expect(syncState(s)).toEqual({ pending: 1, fsyncs: 0 });
  yield* store.rememberProbes([{ target: key, object: receipt, hit: false }]);
  expect(syncState(s)).toEqual({ pending: 0, fsyncs: 2 });
  const packetDigest = yield* store.put(Buffer.from('{"packet":1}'));
  expect(syncState(s)).toEqual({ pending: 1, fsyncs: 2 });
  expect(yield* store.packet(lease, packetDigest)).toBe(packetDigest);
  expect(syncState(s)).toEqual({ pending: 0, fsyncs: 3 });
});

function observedPublishLayer(root: string) {
  const paths: string[] = [];
  const layer = Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const s = yield* open(root);
      const store = service(s);
      const { closeJournal } = store;
      assert(closeJournal);
      return {
        ...store,
        closeJournal: (lease, closed) =>
          Effect.gen(function* () {
            using tracker = trackFsyncs(s.base);
            for (let i = 0; i < 48; i++)
              fs.writeFileSync(join(lease.directory, i + ".jsonl"), JSON.stringify({ i }));
            yield* closeJournal(lease, closed);
            paths.push(...tracker.paths);
          }),
        publish: (l: Lease, p: Publication) =>
          Effect.sync(() => {
            using tracker = trackFsyncs(s.base);
            for (let i = 0; i < 5285; i++)
              put({ store: s, data: Buffer.from("staged-extra-" + i) });
            for (const byte of [1, 2, 3]) put({ store: s, data: Buffer.alloc(700000, byte) });
            s.verified?.release(s);
            const report = publish({ store: s, lease: l, value: p });
            paths.push(...tracker.paths);
            return report;
          }),
      };
    }),
  );
  return { layer, paths };
}

test("publication seals thousands of objects in one pack with bounded fsyncs", async () => {
  using repo = fixture();
  const { layer, paths } = observedPublishLayer(repo.root);
  const report = await Effect.runPromise(check(repo.root, { calls: 0, red: true }, layer));
  const base = join(repo.root, ".tenet/v2");
  const pack = join(base, "runs", report.id, "objects.pack");
  expect(fs.statSync(pack).size).toBeGreaterThan(0);
  expect(fs.existsSync(join(base, "objects"))).toBeFalse();
  expect(fs.readdirSync(join(base, "sessions"))).toEqual([]);
  if (!fastTestIO()) {
    expect(paths.filter((p) => p.endsWith("/objects.pack"))).toHaveLength(1);
    expect(paths.length).toBeLessThanOrEqual(6);
  }
  await scoped(function* () {
    const history = yield* openHistory(repo.root);
    const archive = yield* history.read("R1");
    expect(archive.seal.pi.length).toBeGreaterThanOrEqual(48);
    expect(archive.report.id).toBe(report.id);
    expect(archive.links.map((l) => l.call)).toEqual(["a", "b"]);
    const store = service(yield* open(repo.root));
    for (const byte of [3, 1, 2]) {
      const data = Buffer.alloc(700000, byte);
      const digest = hashBytes(data);
      expect(hashBytes(yield* store.get(digest))).toBe(digest);
      expect(hashBytes(yield* archive.get(digest))).toBe(digest);
    }
    const last = archive.seal.objects.at(-1);
    assert(last, "Missing last object");
    const raw = fs.readFileSync(pack);
    raw.writeUInt8(raw.readUInt8(0) ^ 1, 0);
    fs.writeFileSync(pack, raw);
    const cold = service(yield* open(repo.root));
    expect(hashBytes(yield* cold.get(last))).toBe(last);
    expect((yield* Effect.result(history.read("R1")))._tag).toBe("Failure");
  });
}, 30000);

test("visible rejects tampered moved journal when reusing install verification", async () => {
  using repo = fixture();
  const layer = Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const s = yield* open(repo.root);
      const store = service(s);
      return {
        ...store,
        publish: (l: Lease, p: Publication) =>
          Effect.sync(() => {
            const item = intent({ store: s, lease: l, value: p });
            writeStage(item);
            moveJournal(item);
            const installed = install(item);
            const final = locations(s, l.id).final;
            fs.writeFileSync(join(final, "pi", "injected.jsonl"), "bad", { mode: 0o600 });
            const data = load({
              dir: final,
              manifest: item.files.data.manifest,
              report: item.files.data.seal.report,
            });
            expect(() => visible({ store: s, id: l.id, epoch: l.epoch, data, installed })).toThrow(
              "Changed moved journal",
            );
            return data.report;
          }),
      };
    }),
  );
  await Effect.runPromise(check(repo.root, { calls: 0, red: true }, layer));
});

test("a failed publishing transition restores the active log and references for retry", async () => {
  using repo = fixture();
  const layer = Layer.effect(
    RunStore,
    Effect.gen(function* () {
      const s = yield* open(repo.root);
      return {
        ...service(s),
        publish: (lease: Lease, value: Publication) =>
          Effect.sync(() => {
            const log = lease.directory + ".objects.log";
            const before = references({ store: s, run: lease.id });
            const size = fs.statSync(log).size;
            const dirty = s.log?.dirty;
            s.db.exec(`CREATE TEMP TRIGGER reject_publish BEFORE UPDATE OF state ON runs
              WHEN NEW.state='publishing' BEGIN SELECT RAISE(ABORT, 'stop publication'); END`);
            expect(() => intent({ store: s, lease, value })).toThrow("stop publication");
            expect(s.db.query("SELECT * FROM pending").get()).toBeNull();
            expect(references({ store: s, run: lease.id })).toEqual(before);
            expect(fs.statSync(log).size).toBe(size);
            expect(s.log?.dirty).toBe(dirty);
            s.db.exec("DROP TRIGGER reject_publish");
            return publish({ store: s, lease, value });
          }),
      };
    }),
  );
  const report = await Effect.runPromise(check(repo.root, { calls: 0 }, layer));
  await scoped(function* () {
    const history = yield* openHistory(repo.root);
    expect((yield* history.read(report.run)).report).toEqual(report);
  });
});
