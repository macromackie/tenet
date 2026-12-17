import { expect } from "bun:test";
import { Effect } from "effect";
import { chmodSync, lstatSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { status } from "../../src/cli/status.ts";
import { fingerprint, hashBytes } from "../../src/snapshot/index.ts";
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
  const { report } = yield* Effect.scoped(status(root, path, true));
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
  const manifest = JSON.parse(readFileSync(join(base, "runs", run.id, "manifest.json"), "utf8"));
  writeFileSync(join(base, "objects", manifest.plan.slice(3)), "corrupt");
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
    writer.db.exec("PRAGMA user_version=3");
    expect((yield* inspect(root)).latest).toBeNull();
    writer.db.exec("PRAGMA user_version=2; DROP TABLE pins");
    expect((yield* inspect(root)).latest).toBeNull();
  },
);
