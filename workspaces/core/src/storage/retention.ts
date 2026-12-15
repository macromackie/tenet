import type { Database } from "bun:sqlite";
import { lstatSync, readdirSync, unlinkSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { decode, invalid, io, sql } from "./errors.ts";
import { directory, remove, RunId } from "./files.ts";
import { type ObjectFiles, Digests, objectPath, references } from "./objects.ts";
import { latestSummary } from "./summary.ts";
import { pruneChunks } from "./chunks.ts";
import { pruneMemos } from "./queries.ts";
import { invalidateSummary, withRecovery } from "./recovery.ts";
import { exists } from "./sqlite.ts";

export type Budget = { runs: number; bytes: number };
export const DEFAULT_RETENTION = Object.freeze({ runs: 50, bytes: 256 * 1024 * 1024 });
const Runs = Schema.Array(Schema.Struct({ id: RunId }));
const Revision = Schema.Struct({ data_version: Schema.Int });
const Checkpoint = Schema.Struct({ busy: Schema.Int, log: Schema.Int, checkpointed: Schema.Int });

function fileBytes(path: string): number {
  const info = lstatSync(path, { throwIfNoEntry: false });
  if (!info || info.isSymbolicLink()) return 0;
  if (!info.isDirectory()) return info.size;
  let bytes = 0;
  for (const name of readdirSync(path)) bytes += fileBytes(join(path, name));
  return bytes;
}

const runSize = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  id: string,
  counted: Set<string>,
  written?: ObjectFiles,
) {
  const path = join(base, "runs", id);
  let bytes = (yield* directory(path)) ? yield* io(() => fileBytes(path)) : 0;
  const keys = yield* references(db, id);
  return yield* io(() => {
    for (const { digest } of keys) {
      if (counted.has(digest)) continue;
      counted.add(digest);
      const file = written?.get(digest);
      bytes += file ? Buffer.byteLength(file.text) : fileBytes(objectPath(base, digest));
    }
    return bytes;
  });
});

const retireSummaries = Effect.fnUntraced(function* (
  base: string,
  rows: typeof Runs.Type,
  retained: number,
) {
  const removed = new Set(rows.slice(retained).map((row) => row.id));
  for (const overlay of [false, true]) {
    const latest = yield* latestSummary(base, overlay);
    if (!retained || (latest && removed.has(latest.run))) yield* invalidateSummary(base, overlay);
  }
});

const prune = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  keep: Budget,
  written?: ObjectFiles,
) {
  const raw = yield* sql(() => db.query("SELECT id FROM runs ORDER BY seq DESC").all());
  const rows = yield* decode(Runs, raw);
  const counted = new Set<string>();
  yield* pruneChunks(db, Math.min(48 * 1024 ** 2, Math.floor((keep.bytes * 3) / 16)));
  yield* pruneMemos(db, Math.min(4 * 1024 ** 2, Math.floor(keep.bytes / 16)));
  let bytes = yield* io(() =>
    [
      "index.sqlite",
      "index.sqlite-shm",
      "index.sqlite-wal",
      "playbook.md",
      "latest-summary",
      "latest-overlay-summary",
    ].reduce((n, name) => n + fileBytes(join(base, name)), 0),
  );
  let retained = 0;
  for (const { id } of rows) {
    if (retained >= keep.runs || !keep.bytes) break;
    bytes += yield* runSize(db, base, id, counted, written);
    if (bytes > keep.bytes) {
      if (!retained) {
        retained++;
        yield* sql(() => db.query("INSERT OR IGNORE INTO retired_sessions VALUES (?)").run(id));
      }
      break;
    }
    retained++;
  }
  if (retained < rows.length) yield* retireSummaries(base, rows, retained);
  yield* sql(() => {
    const retire = db.query("INSERT INTO retired_ids VALUES (?)");
    const drop = db.query("DELETE FROM runs WHERE id = ?");
    for (const { id } of rows.slice(retained)) {
      retire.run(id);
      drop.run(id);
    }
  });
});

const sweep = Effect.fnUntraced(function* (db: Database, base: string) {
  const sessions = yield* sql(() => db.query("SELECT id FROM retired_sessions").all());
  for (const { id } of yield* decode(Runs, sessions)) {
    const run = join(base, "runs", id);
    if (yield* directory(run)) yield* remove(join(run, "pi"));
  }
  yield* sql(() => db.run("DELETE FROM retired_sessions"));
  for (const name of yield* io(() => readdirSync(join(base, "runs")))) {
    if (
      Schema.is(RunId)(name) &&
      (yield* exists(db, "SELECT 1 FROM retired_ids WHERE id = ?", name))
    )
      yield* remove(join(base, "runs", name));
  }

  const raw = yield* sql(() => db.query("SELECT DISTINCT digest FROM run_objects").all());
  const live = new Set((yield* decode(Digests, raw)).map((row) => row.digest));
  yield* io(() => {
    for (const name of readdirSync(join(base, "objects"))) {
      const digest = "b3:" + name;
      if (K.isDigest(digest) && !live.has(digest)) unlinkSync(objectPath(base, digest));
    }
  });
});

const revision = Effect.fnUntraced(function* (db: Database) {
  const raw = yield* sql(() => db.query("PRAGMA data_version").get());
  return (yield* decode(Revision, raw)).data_version;
});

export const collect = Effect.fn("tenet.storage.collect")(function* (
  db: Database,
  base: string,
  keep: Budget,
  written?: ObjectFiles,
) {
  const validCount = Number.isSafeInteger(keep.runs) || keep.runs === Infinity;
  if (!validCount || keep.runs < 0 || typeof keep.bytes !== "number" || !(keep.bytes >= 0))
    return yield* invalid("Invalid retention budget");
  yield* withRecovery(db, base, prune(db, base, keep, written));

  // A reader pinned before the commit prevents checkpointing the retirement.
  const before = yield* revision(db);
  const raw = yield* sql(() => db.query("PRAGMA wal_checkpoint(PASSIVE)").get());
  const checkpoint = yield* decode(Checkpoint, raw);
  if (checkpoint.busy || checkpoint.log !== checkpoint.checkpointed) return;
  yield* withRecovery(
    db,
    base,
    Effect.gen(function* () {
      if ((yield* revision(db)) === before) yield* sweep(db, base);
    }),
  );
});
