import { expect } from "bun:test";
import { Effect, Tracer } from "effect";
import { chmodSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { status } from "../../src/cli/status.ts";
import { workingTree } from "../../src/cli/working-tree.ts";
import { openProject } from "../../src/contracts/index.ts";
import { statusHistory } from "../../src/storage/index.ts";
import { standards } from "../../src/tools/index.ts";
import { DerivedSummaryStore, fingerprint, hashBytes } from "../../src/snapshot/index.ts";
import { open } from "../../src/storage/sqlite.ts";
import { service } from "../../src/storage/runs.ts";
import { scenario, type Repository } from "../fixture.ts";
import { budget, check, policy, policyPath, source } from "../check/driver.ts";

function inventory(root: string) {
  const paths = ["", ...readdirSync(root, { recursive: true, encoding: "utf8" })].sort();
  return paths.map((name) => {
    const path = join(root, name);
    const info = lstatSync(path, { bigint: true });
    const digest = info.isFile() ? hashBytes(readFileSync(path)) : null;
    return [name, info.ino, info.mode, info.ctimeNs, info.mtimeNs, digest];
  });
}

const inspect = Effect.fnUntraced(function* (root: string, path: string | null = null) {
  const before = inventory(root);
  const { report } = yield* Effect.scoped(status(root, path));
  expect(inventory(root)).toEqual(before);
  return report;
});

const setup = Effect.fnUntraced(function* ({ git, write, commit }: Repository) {
  yield* git("init", "-q");
  yield* write(policyPath, policy);
  yield* write("src/mail.ts", source);
  yield* commit();
});

scenario("status leaves checkout, Git, summaries and sealed history untouched", function* (repo) {
  yield* setup(repo);
  const { root } = repo;
  expect((yield* inspect(root)).latest).toBeNull();
  expect((yield* inspect(root, "src/new.ts")).guide?.hypothetical).toBeTrue();
  const run = yield* check(root, { calls: 0 });
  expect((yield* inspect(root)).fresh).toBeTrue();
  expect((yield* inspect(root, policyPath)).latest).toBe(run.run);
  expect((yield* inspect(root, "src/mail.ts")).latestClaims?.length).toBe(run.claims.length);
  const dirs = [root, join(root, ".tenet"), join(root, ".tenet/v2")];
  yield* Effect.acquireRelease(
    Effect.sync(() => dirs.forEach((dir) => chmodSync(dir, 0o555))),
    () => Effect.sync(() => dirs.forEach((dir) => chmodSync(dir, 0o700))),
  );
  expect((yield* inspect(root)).fresh).toBeTrue();
  expect((yield* inspect(root, "src/mail.ts")).latest).toBe(run.run);
});

scenario("status reuses checked Git windows without writing on hits or misses", function* (repo) {
  yield* setup(repo);
  const { root } = repo;
  yield* repo.write("test/mail.ts", "// committed\n");
  yield* repo.commit();
  const reads: string[] = [];
  const tracer = Tracer.make({
    span(options) {
      if (["tenet.snapshot.captureHistory", "tenet.snapshot.historyBlobs"].includes(options.name))
        reads.push(options.name);
      return Tracer.nativeTracer.span(options);
    },
  });
  const read = () =>
    inspect(root).pipe(
      Effect.withTracer(tracer),
      Effect.provideService(DerivedSummaryStore, {
        read: () => Effect.succeed(null),
        write: () => Effect.die("Status used a writable summary store"),
      }),
    );
  const cold = yield* read();
  expect(reads).toContain("tenet.snapshot.historyBlobs");
  reads.length = 0;
  yield* check(root, { calls: 0 });
  yield* repo.write("test/mail.ts", "// committed\n// proposed\n");
  const warm = yield* read();
  expect(warm.testTrends?.current?.test.net).toBe(1);
  expect(warm.testTrends?.recent).toEqual(cold.testTrends?.recent);
  expect(warm.testTrends?.trailing).toEqual(cold.testTrends?.trailing);
  expect(reads).toEqual([]);
  yield* repo.write(policyPath, policy + "\nDelivery must be idempotent.");
  expect((yield* read()).testTrends?.current?.test.net).toBe(1);
  expect(reads).toContain("tenet.snapshot.historyBlobs");
  yield* repo.write(policyPath, policy);
  yield* repo.git("add", "test/mail.ts");
  yield* repo.git("commit", "--no-gpg-sign", "-qm", "promote edit");
  const next = yield* read();
  expect(next.testTrends).toMatchObject({
    trailing: { test: { net: 2 } },
    current: { test: { net: 0 } },
  });
});

scenario(
  "status verifies only matching prior audits and rejects damaged evidence",
  function* (repo) {
    yield* setup(repo);
    const { root } = repo;
    const audit = yield* check(root, { calls: 0 });
    const skipped = yield* check(root, { calls: 0, scope: "changed" });
    const latest = yield* check(root, { calls: 0, scope: "changed", fresh: true });
    const project = yield* openProject({ root, base: null, browse: true }, standards);
    const store = yield* statusHistory(root);
    if (!store) throw new Error("Missing published history");
    const verified: string[] = [];
    const tree = yield* workingTree(project, null, {
      ...store,
      read(run) {
        verified.push(run);
        return store.read(run);
      },
    });
    expect(latest.previous).toBe(skipped.run);
    expect(tree.rubric?.run).toBe(audit.run);
    expect(verified).toEqual([audit.run]);
    const runs = join(root, ".tenet/v2/runs");
    const metadata = join(runs, skipped.id, "report.json");
    const original = readFileSync(metadata);
    writeFileSync(metadata, Buffer.concat([original, Buffer.from(" ")]));
    expect((yield* inspect(root)).rubric).toBeUndefined();
    writeFileSync(metadata, original);
    writeFileSync(join(runs, audit.id, "pi/log.jsonl"), "corrupt");
    const damaged = yield* inspect(root);
    expect(damaged.latest).toBe(latest.run);
    expect(damaged.rubric).toBeUndefined();
  },
);

scenario(
  "status sees committed WAL frames but ignores an active writer's private changes",
  function* (repo) {
    yield* setup(repo);
    const { root } = repo;
    const writer = yield* open(root);
    writer.db.exec("PRAGMA wal_checkpoint(TRUNCATE)");
    const run = yield* check(root, { calls: 0 });
    yield* service(writer).acquire(fingerprint("active"), false, budget(30000));
    writer.db.exec("DELETE FROM entries; BEGIN IMMEDIATE; DELETE FROM heads");
    expect((yield* inspect(root)).latest).toBe(run.run);
    expect((yield* inspect(root, "src/mail.ts")).fresh).toBeTrue();
    writer.db.exec("ROLLBACK");
    writer.db.query("UPDATE runs SET head=? WHERE id=?").run(fingerprint("different head"), run.id);
    expect((yield* inspect(root)).latest).toBeNull();
  },
);

scenario("status refuses stale and damaged evidence without repairing it", function* (repo) {
  yield* setup(repo);
  const { root } = repo;
  const run = yield* check(root, { calls: 0 });
  yield* repo.write("src/mail.ts", "export const send=2");
  expect(yield* inspect(root)).toMatchObject({ latest: run.run, fresh: false, latestClaims: [] });
  yield* repo.write("src/mail.ts", source);
  const base = join(root, ".tenet/v2");
  const dir = join(base, "runs", run.id);
  const journal = join(dir, "pi/log.jsonl");
  const original = readFileSync(journal);
  writeFileSync(journal, Buffer.alloc(original.length));
  expect((yield* inspect(root)).latest).toBeNull();
  writeFileSync(journal, original);
  expect((yield* inspect(root)).fresh).toBeTrue();
  writeFileSync(join(dir, "objects.pack"), "corrupt");
  expect(yield* inspect(root, "src/mail.ts")).toMatchObject({
    fresh: false,
    latest: null,
    latestClaims: [],
  });
  writeFileSync(join(base, "index.sqlite"), "");
  expect((yield* inspect(root)).latest).toBeNull();
});

scenario(
  "status rejects unsafe permissions, foreign formats and incomplete schemas",
  function* (repo) {
    yield* setup(repo);
    const { root } = repo;
    yield* check(root, { calls: 0 });
    const index = join(root, ".tenet/v2/index.sqlite");
    chmodSync(index, 0o644);
    expect((yield* inspect(root)).latest).toBeNull();
    chmodSync(index, 0o600);
    const writer = yield* open(root);
    writer.db.exec("PRAGMA user_version=4");
    expect((yield* inspect(root)).latest).toBeNull();
    writer.db.exec("PRAGMA user_version=3; DROP TABLE pins");
    expect((yield* inspect(root)).latest).toBeNull();
  },
);
