import { Database } from "bun:sqlite";
import { constants, copyFileSync, lstatSync } from "node:fs";
import { join } from "node:path";
import { Effect, Schedule, Scheduler, Schema } from "effect";
import { corrupt, decode, io, sql, type StorageError, StorageSqliteError } from "./errors.ts";
import { checkDirectories, directory, entry, temporary } from "./files.ts";

const schema = `
  CREATE TABLE IF NOT EXISTS session_writers (
    id TEXT PRIMARY KEY COLLATE NOCASE, token TEXT NOT NULL, pid INTEGER NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS query_chunks (
    address TEXT PRIMARY KEY, data TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS query_batches (
    id TEXT PRIMARY KEY, address TEXT REFERENCES query_chunks(address), checksum TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS memos (
    id TEXT PRIMARY KEY, json TEXT NOT NULL, checksum TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS memo_deps (
    memo TEXT REFERENCES memos(id), dep TEXT, PRIMARY KEY (dep, memo)
  ) STRICT;
  CREATE INDEX IF NOT EXISTS outgoing ON memo_deps(memo);
  CREATE TABLE IF NOT EXISTS runs (
    seq INTEGER PRIMARY KEY AUTOINCREMENT, id TEXT UNIQUE NOT NULL, manifest TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS summary_heads (
    overlay INTEGER PRIMARY KEY, run TEXT UNIQUE REFERENCES runs(id) ON DELETE CASCADE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS advisory_blocks (
    digest TEXT PRIMARY KEY, data TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS advisories (
    run TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE, json TEXT NOT NULL, checksum TEXT NOT NULL
  ) STRICT;
  CREATE TABLE IF NOT EXISTS run_objects (
    run TEXT REFERENCES runs(id) ON DELETE CASCADE, digest TEXT, PRIMARY KEY (run, digest)
  ) STRICT;
  CREATE TABLE IF NOT EXISTS retired_ids (id TEXT PRIMARY KEY) STRICT;
  CREATE TABLE IF NOT EXISTS retired_sessions (
    id TEXT PRIMARY KEY REFERENCES runs(id) ON DELETE CASCADE
  ) STRICT;
  CREATE TABLE IF NOT EXISTS pending_publications (
    id TEXT PRIMARY KEY, stage TEXT UNIQUE NOT NULL, report TEXT NOT NULL,
    manifest TEXT NOT NULL, objects TEXT NOT NULL, session INTEGER NOT NULL CHECK(session IN (0, 1))
  ) STRICT;
`;

const hasIndex = Effect.fnUntraced(function* (base: string) {
  if (!(yield* directory(base))) return false;
  const info = yield* entry(join(base, "index.sqlite"));
  if (!info) return false;
  if (!info.isFile()) return yield* corrupt("Invalid storage index");
  return true;
});

function connect(path: string, create: boolean) {
  return Effect.acquireRelease(
    sql(() => new Database(path, { create, readwrite: true })),
    (db) => Effect.orDie(sql(() => db.close())),
  );
}

export const writer = Effect.fn("tenet.storage.writer")(function* (base: string) {
  yield* checkDirectories(base, true);
  const db = yield* connect(join(base, "index.sqlite"), !(yield* hasIndex(base)));
  yield* sql(() => {
    db.run("PRAGMA busy_timeout = 5000");
    db.run("PRAGMA auto_vacuum = FULL");
    db.run("PRAGMA journal_mode = WAL");
    db.run("PRAGMA journal_size_limit = 1048576");
    db.run("PRAGMA synchronous = FULL");
    db.run("PRAGMA foreign_keys = ON");
    db.transaction(() => db.run(schema)).immediate();
  });
  return db;
});

// SQLite transactions share a synchronous handle. Never yield to another fiber mid-transaction.
export function transaction<A>(
  db: Database,
  action: Effect.Effect<A, StorageError>,
  readOnly = false,
) {
  return Effect.gen(function* () {
    yield* sql(() => db.run(readOnly ? "BEGIN" : "BEGIN IMMEDIATE"));
    return yield* action.pipe(
      Effect.tap(() => sql(() => db.run("COMMIT"))),
      Effect.catchCause((cause) =>
        sql(() => {
          if (db.inTransaction) db.run("ROLLBACK");
        }).pipe(Effect.andThen(Effect.failCause(cause))),
      ),
    );
  }).pipe(Effect.uninterruptible, Effect.provideService(Scheduler.PreventSchedulerYield, true));
}

const Present = Schema.NullOr(Schema.Struct({ present: Schema.Literal(1) }));
export function exists(db: Database, query: string, ...params: string[]) {
  return sql(() =>
    db.query("SELECT 1 AS present WHERE EXISTS (" + query + ")").get(...params),
  ).pipe(
    Effect.flatMap((row) => decode(Present, row)),
    Effect.map((row) => row !== null),
  );
}

const version = Effect.fnUntraced(function* (path: string) {
  const stat = yield* io(() => lstatSync(path, { bigint: true, throwIfNoEntry: false }));
  if (!stat) return null;
  if (!stat.isFile()) return yield* corrupt("Invalid storage index or WAL");
  return [stat.ino, stat.size, stat.ctimeNs].join(":");
});

const indexState = Effect.fnUntraced(function* (path: string) {
  return { index: yield* version(path), wal: yield* version(path + "-wal") };
});

type Read<A> = (db: Database) => Effect.Effect<A, StorageError>;

function isolated<A>(base: string, path: string, wal: boolean, read: Read<A>) {
  // Even read-only SQLite handles can update the shared WAL read marks.
  return Effect.scoped(
    Effect.gen(function* () {
      const temp = yield* temporary(base, "tenet-history-");
      const copy = join(temp, "index.sqlite");
      yield* io(() => {
        copyFileSync(path, copy, constants.COPYFILE_FICLONE);
        if (wal) copyFileSync(path + "-wal", copy + "-wal", constants.COPYFILE_FICLONE);
      });
      const db = yield* connect(copy, false);
      yield* sql(() => db.run("PRAGMA query_only = ON"));
      return yield* read(db);
    }),
  );
}

export const readIndex = Effect.fn("tenet.storage.readIndex")(function* <A>(
  base: string,
  read: Read<A>,
) {
  if (!(yield* hasIndex(base))) return null;
  const path = join(base, "index.sqlite");
  const changed = new StorageSqliteError({
    message: "Storage index changed repeatedly during read",
  });
  return yield* Effect.gen(function* () {
    const before = yield* indexState(path);
    const result = yield* Effect.result(isolated(base, path, before.wal !== null, read));
    const after = yield* indexState(path);
    if (before.index !== after.index || before.wal !== after.wal) return yield* changed;
    return yield* Effect.fromResult(result);
  }).pipe(Effect.retry({ while: (error) => error === changed, schedule: Schedule.recurs(2) }));
});

export function usedRun(db: Database, id: string) {
  const used = "SELECT 1 FROM runs WHERE id = ? UNION SELECT 1 FROM retired_ids WHERE id = ?";
  return exists(db, used, id, id);
}
