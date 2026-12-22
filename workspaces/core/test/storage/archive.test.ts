import { test, expect } from "bun:test";
import { strict as assert } from "node:assert";
import { join } from "node:path";
import { linkSync, mkdirSync, readFileSync, writeFileSync, statSync, unlinkSync } from "node:fs";
import { Effect } from "effect";
import { directory, scoped } from "../fixture.ts";
import { fixture } from "../check/driver.ts";
import { open, type Store } from "../../src/storage/sqlite.ts";
import { openHistory, rebuildHistory } from "../../src/storage/index.ts";
import { bytes, StoredChecklist } from "../../src/check/index.ts";
import { hashBytes } from "../../src/snapshot/index.ts";
import { decode, line, load, prepareReport } from "../../src/storage/report.ts";
import { verifyPack, writePack } from "../../src/storage/pack.ts";
import { Verified } from "../../src/storage/verified.ts";
import { service } from "../../src/storage/runs.ts";
import { locations } from "../../src/storage/sessions.ts";

test.concurrent("offline entry rebuild requires a matching scanner and preserves both tool calls", async () => {
  using repo = fixture();
  await repo.run({ calls: 0, red: true });
  await scoped(function* () {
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
    assert(copy && archive.pi, "Missing archive");
    const original = join(archive.pi, "log.jsonl");
    const raw = readFileSync(original);
    writeFileSync(join(copy, "log.jsonl"), "changed");
    expect(readFileSync(original)).toEqual(raw);
    expect(statSync(original).mode & 0o777).toBe(0o600);
  });
});
for (const target of ["frame", "footer", "report", "session", "hard-linked pack"])
  test.concurrent("corrupt " + target + " cannot be served", async () => {
    using repo = fixture();
    const report = await repo.run();
    await scoped(function* () {
      const history = yield* openHistory(repo.root);
      const archive = yield* history.read("R1");
      const dir = join(repo.root, ".tenet/v2/runs", report.id);
      if (target === "hard-linked pack") {
        linkSync(join(dir, "objects.pack"), join(repo.root, "second-link"));
      } else if (target === "frame" || target === "footer") {
        const path = join(dir, "objects.pack");
        const bytes = readFileSync(path);
        const offset = target === "frame" ? 0 : bytes.length - 41;
        bytes.writeUInt8(bytes.readUInt8(offset) ^ 1, offset);
        writeFileSync(path, bytes);
        expect((yield* Effect.result(archive.get(archive.seal.document)))._tag).toBe("Failure");
      } else
        writeFileSync(join(dir, target === "report" ? "report.json" : "pi/log.jsonl"), "tampered");
      expect((yield* Effect.result(history.read("R1")))._tag).toBe("Failure");
    });
  });

test("a correctly hashed report with a retired maintenance score is rejected", async () => {
  using repo = fixture();
  const report = await repo.run();
  await scoped(function* () {
    const { seal } = yield* (yield* openHistory(repo.root)).read(report.run);
    const { maintenance } = report;
    assert(maintenance);
    const score = { ...maintenance.score, disputed: 0 };
    const raw = line({ ...report, maintenance: { ...maintenance, score } });
    const digest = hashBytes(raw);
    const encoded = line({ ...seal, report: digest });
    const dir = join(repo.root, ".tenet/v2/runs", seal.id);
    writeFileSync(join(dir, "report.json"), raw);
    writeFileSync(join(dir, "manifest.json"), encoded);
    expect(() => load({ dir, manifest: hashBytes(encoded), report: digest })).toThrow();
  });
});

const makeLegacy = Effect.fnUntraced(function* (state: Store) {
  const store = service(state);
  const { seal } = yield* store.read("R1");
  const dir = join(state.base, "objects");
  mkdirSync(dir, { mode: 0o700, recursive: true });
  for (const id of seal.objects) {
    const data = yield* store.get(id);
    const raw =
      id === seal.document
        ? Buffer.concat([Buffer.from("TZ01"), Bun.zstdCompressSync(data)])
        : data;
    writeFileSync(join(dir, id.slice(3)), raw, { mode: 0o600 });
  }
  unlinkSync(join(locations(state, seal.id).final, "objects.pack"));
  return seal;
});

test("a complete loose archive cannot replace a missing pack or supply a member", async () => {
  using repo = fixture();
  await repo.run();
  const seal = await scoped(function* () {
    return yield* makeLegacy(yield* open(repo.root));
  });
  await scoped(function* () {
    const store = service(yield* open(repo.root));
    expect((yield* Effect.result(store.read(seal.run)))._tag).toBe("Failure");
    for (const digest of [seal.document, seal.entries])
      expect((yield* Effect.result(store.get(digest)))._tag).toBe("Failure");
  });
});

test("a valid frame cannot substitute changed bytes for a verified member", () => {
  using repo = directory();
  const verified = new Verified();
  const original = Buffer.from("original");
  const id = verified.reader.digest(original);
  original.fill(0);
  writePack({ dir: repo.root, objects: [id], read: () => original });
  expect(() =>
    verifyPack({
      path: join(repo.root, "objects.pack"),
      ids: [id],
      registry: verified,
      staged: true,
    }),
  ).toThrow("Corrupt pack member");
});

test("report and checklist share only matching canonical fields", async () => {
  using repo = fixture();
  const report = await repo.run({ calls: 0, red: true });
  await scoped(function* () {
    const archive = yield* (yield* openHistory(repo.root)).read(report.run);
    const raw = yield* archive.get(archive.seal.document);
    const doc = decode({ schema: StoredChecklist, raw });
    expect(raw).toEqual(bytes(doc));
    expect(archive.seal.report).toBe(hashBytes(line(report)));
    expect(() => prepareReport({ report: { ...report, findings: [] }, doc })).toThrow(
      "Invalid checklist proof",
    );
  });
});
