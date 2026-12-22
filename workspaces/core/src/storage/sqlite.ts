import { Database, type SQLQueryBindings } from "bun:sqlite";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import { strict as assert } from "node:assert";
import { Lease } from "../check/index.ts";
import { fastTestIO, prepare, regular, stat } from "./files.ts";
import type { Verified } from "./verified.ts";
import { io } from "./errors.ts";
const legacy = `
CREATE TABLE IF NOT EXISTS entry_claims(run TEXT,conversation INTEGER,entry INTEGER,rowId TEXT,claim TEXT,
 PRIMARY KEY(run,conversation,entry,rowId,claim),FOREIGN KEY(run,conversation,entry) REFERENCES entries ON DELETE CASCADE) STRICT;
CREATE INDEX IF NOT EXISTS row_claims ON entry_claims(run,rowId,claim);
`;
const membership = `
CREATE TABLE IF NOT EXISTS entry_rows(run TEXT,conversation INTEGER,entry INTEGER,rowId TEXT,
 PRIMARY KEY(run,conversation,entry,rowId),FOREIGN KEY(run,conversation,entry) REFERENCES entries ON DELETE CASCADE) STRICT, WITHOUT ROWID;
CREATE INDEX IF NOT EXISTS rows_by_id ON entry_rows(run,rowId);
CREATE TABLE IF NOT EXISTS entry_claims(run TEXT,conversation INTEGER,entry INTEGER,claim TEXT,
 PRIMARY KEY(run,conversation,entry,claim),FOREIGN KEY(run,conversation,entry) REFERENCES entries ON DELETE CASCADE) STRICT, WITHOUT ROWID;`;
const common = `
CREATE TABLE IF NOT EXISTS runs(
 seq INTEGER PRIMARY KEY AUTOINCREMENT,id TEXT NOT NULL UNIQUE,identity TEXT NOT NULL,previous TEXT,
 started INTEGER NOT NULL,deadline INTEGER NOT NULL,state TEXT NOT NULL CHECK(state IN ('running','publishing','published','abandoned','retired')),
 head TEXT,plan TEXT,manifest TEXT,report TEXT,stale INTEGER CHECK(stale IN (0,1)),trust TEXT,epoch INTEGER NOT NULL,packet TEXT) STRICT;
CREATE INDEX IF NOT EXISTS matching ON runs(identity,state,seq);
CREATE TABLE IF NOT EXISTS writer(singleton INTEGER PRIMARY KEY CHECK(singleton=1),run TEXT UNIQUE REFERENCES runs(id),
 token TEXT NOT NULL UNIQUE,host TEXT NOT NULL,pid INTEGER NOT NULL,epoch INTEGER NOT NULL,heartbeat INTEGER NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS pending(run TEXT PRIMARY KEY REFERENCES runs(id),stage TEXT UNIQUE NOT NULL,
 epoch INTEGER NOT NULL,manifest TEXT NOT NULL,report TEXT NOT NULL,piDigest TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS objects(digest TEXT PRIMARY KEY,size INTEGER NOT NULL,kind TEXT NOT NULL) STRICT;
CREATE TABLE IF NOT EXISTS run_objects(run TEXT REFERENCES runs(id),digest TEXT REFERENCES objects(digest),PRIMARY KEY(run,digest)) STRICT;
CREATE TABLE IF NOT EXISTS origins(run TEXT REFERENCES runs(id),source TEXT REFERENCES runs(id),claim TEXT,PRIMARY KEY(run,source,claim)) STRICT;
CREATE TABLE IF NOT EXISTS probes(key TEXT PRIMARY KEY,receipt TEXT REFERENCES objects(digest),producer TEXT REFERENCES runs(id)) STRICT;
CREATE TABLE IF NOT EXISTS run_probes(run TEXT REFERENCES runs(id),key TEXT,receipt TEXT REFERENCES objects(digest),PRIMARY KEY(run,key)) STRICT;
CREATE TABLE IF NOT EXISTS entries(run TEXT REFERENCES runs(id),conversation INTEGER,entry INTEGER,task INTEGER,call TEXT,kind TEXT,worker TEXT,artifact TEXT,
 PRIMARY KEY(run,conversation,entry)) STRICT;
CREATE TABLE IF NOT EXISTS entry_calls(run TEXT,conversation INTEGER,entry INTEGER,ordinal INTEGER,call TEXT,task INTEGER,
 PRIMARY KEY(run,conversation,entry,ordinal),FOREIGN KEY(run,conversation,entry) REFERENCES entries ON DELETE CASCADE) STRICT;
CREATE INDEX IF NOT EXISTS conversation_calls ON entries(run,conversation,call);
CREATE INDEX IF NOT EXISTS tasks ON entries(run,task);
CREATE INDEX IF NOT EXISTS calls ON entry_calls(run,call);
CREATE TABLE IF NOT EXISTS pins(token TEXT PRIMARY KEY,run TEXT REFERENCES runs(id),owner TEXT,reason TEXT) STRICT;
CREATE TABLE IF NOT EXISTS heads(name TEXT PRIMARY KEY,run TEXT REFERENCES runs(id)) STRICT;`;
const claims = "CREATE INDEX IF NOT EXISTS claims ON entry_claims(run,claim);";
const schema = common + membership + claims + "PRAGMA user_version=3;";
export type Store = {
  db: Database;
  base: string;
  verified: Verified | null;
  lease: Lease | null;
  log?: import("./objects.ts").ObjectLog;
  packs?: import("./pack.ts").PackReader;
};
export function one<A>(
  s: Store,
  type: Schema.ConstraintDecoder<A>,
  query: string,
  ...values: SQLQueryBindings[]
) {
  return Schema.decodeUnknownSync(Schema.NullOr(type))(s.db.query(query).get(...values));
}
export function all<A>(
  s: Store,
  type: Schema.ConstraintDecoder<A>,
  query: string,
  ...values: SQLQueryBindings[]
) {
  return Schema.decodeUnknownSync(Schema.Array(type))(s.db.query(query).all(...values));
}
export function atomic<A>(s: Store, work: () => A) {
  return s.db.transaction(work).immediate();
}
export function fence(s: Store, lease = s.lease) {
  assert(lease && s.lease?.token === lease.token && s.lease.id === lease.id, "Writer required");
  const found = s.db
    .query("SELECT run FROM writer WHERE run=? AND token=? AND epoch=? AND pid=?")
    .get(lease.id, lease.token, lease.epoch, process.pid);
  assert(found, "Expired writer lease");
  return lease.id;
}
const version = Schema.Struct({ user_version: Schema.Natural });
export function validateIndex(s: Store) {
  s.db.exec("PRAGMA trusted_schema=OFF; PRAGMA query_only=ON; PRAGMA temp_store=MEMORY");
  validateSchema(s, format(s));
}
function format(s: Store) {
  return one(s, version, "PRAGMA user_version")?.user_version;
}
function validateSchema(s: Store, current: number | undefined) {
  assert(current === 2 || current === 3, "Invalid storage version");
  const definitions = all(
    s,
    Schema.Struct({ sql: Schema.String }),
    "SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT GLOB 'sqlite_*'",
  );
  const expected = (current === 2 ? common + legacy + claims : schema)
    .replaceAll(" IF NOT EXISTS", "")
    .split(";")
    .map((sql) => sql.trim())
    .filter((sql) => sql.startsWith("CREATE"));
  assert.deepEqual(
    definitions.map((row) => row.sql).sort(),
    expected.sort(),
    "Invalid storage schema",
  );
}
function initialize(s: Store) {
  if (format(s) === 3) return;
  atomic(s, () => {
    const current = format(s);
    if (current === 3) return;
    if (current === 0) {
      s.db.exec(schema);
      return;
    }
    validateSchema(s, current);
    s.db.exec(`
      ALTER TABLE entry_claims RENAME TO pairs;
      DROP INDEX claims;
      ${schema}
      INSERT INTO entry_rows SELECT DISTINCT run,conversation,entry,rowId FROM pairs;
      INSERT INTO entry_claims SELECT DISTINCT run,conversation,entry,claim FROM pairs;
      DROP TABLE pairs;`);
  });
}
export const open = Effect.fn("tenet.storage.open")(function* (root: string) {
  const base = yield* io(() => prepare(root));
  const file = join(base, "index.sqlite");
  const db = yield* Effect.acquireRelease(
    io(() => new Database(file, { strict: true })),
    (db) => io(() => db.close()).pipe(Effect.orDie),
  );
  const state: Store = { db, base, verified: null, lease: null };
  yield* io(() => {
    db.exec(
      "PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA trusted_schema=OFF; PRAGMA journal_mode=WAL;",
    );
    db.exec(fastTestIO() ? "PRAGMA synchronous=NORMAL" : "PRAGMA synchronous=FULL");
    initialize(state);
    for (const suffix of ["", "-wal", "-shm"]) if (stat(file + suffix)) regular(file + suffix);
  });
  return state;
});
