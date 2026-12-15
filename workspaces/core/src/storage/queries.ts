import { compress, inflate } from "./blocks.ts";
import type { Database } from "bun:sqlite";
import { Effect, Exit, Request, RequestResolver, Schedule, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { decode, encode, sql, type StorageError } from "./errors.ts";

const RecordRow = Schema.Struct({ json: Schema.String, checksum: K.Digest });
const Edges = Schema.Array(Schema.Struct({ memo: K.Digest }));
const MemoText = Schema.fromJsonString(
  Schema.Struct({
    key: Schema.optionalKey(K.Key),
    hash: K.Digest,
    deps: Schema.Array(K.Dependency),
    value: K.Json,
  }),
);

// Bind the compressed contents to the lookup identity even when the key is omitted.
function checksum(id: K.Digest, json: string) {
  return K.fingerprint(["memo-v5", id, json]);
}

export const pruneMemos = Effect.fnUntraced(function* (db: Database, budget: number) {
  // Include reverse-edge index space in the eviction decision.
  const cut = `SELECT max(rowid) AS boundary FROM (
    SELECT rowid, row_number() OVER newest AS ordinal,
    sum(length(json) + 256 + 384*(SELECT count(*) FROM memo_deps WHERE memo=id)) OVER newest AS bytes
    FROM memos WINDOW newest AS (ORDER BY rowid DESC)
  ) WHERE ordinal > 50000 OR bytes > ?`;
  const row = yield* sql(() => db.query(cut).get(budget));
  const { boundary } = yield* decode(Schema.Struct({ boundary: Schema.NullOr(Schema.Int) }), row);
  if (boundary === null) return;
  yield* sql(() => {
    db.query("DELETE FROM memo_deps WHERE memo IN (SELECT id FROM memos WHERE rowid<=?)").run(
      boundary,
    );
    db.query("DELETE FROM memos WHERE rowid<=?").run(boundary);
  });
});

function persistence(cause: StorageError) {
  return new K.QueryPersistenceError({ message: cause.message, cause });
}

class Load extends Request.Class<{ id: K.Digest }, unknown, StorageError> {}
class Replace extends Request.Class<
  { id: K.Digest; json: string; deps: K.Digest[] },
  void,
  StorageError
> {}

function reads(db: Database) {
  return RequestResolver.make<Load>((entries) =>
    sql(() => {
      if (entries.length === 1) {
        const [entry] = entries;
        const row = db.query("SELECT json, checksum FROM memos WHERE id = ?").get(entry.request.id);
        return entry.completeUnsafe(Exit.succeed(row));
      }
      const ids = entries.map(({ request }) => request.id);
      const rows = db
        .query(`SELECT m.json, m.checksum FROM json_each(?) AS requested
        LEFT JOIN memos AS m ON m.id = requested.value ORDER BY requested.key`)
        .all(JSON.stringify(ids));
      entries.forEach((entry, i) => entry.completeUnsafe(Exit.succeed(rows[i])));
    }),
  );
}

function busy({ cause }: StorageError) {
  return cause instanceof Error && "code" in cause && cause.code === "SQLITE_BUSY";
}

function writes(db: Database) {
  return RequestResolver.make<Replace>((entries) =>
    sql(() => {
      const remove = db.query("DELETE FROM memo_deps WHERE memo = ?");
      const insert = db.query("INSERT OR REPLACE INTO memos VALUES (?, ?, ?)");
      const edge = db.query("INSERT INTO memo_deps (memo, dep) VALUES (?, ?)");
      db.transaction(() => {
        for (const { request } of entries) {
          const { id, json, deps } = request;
          remove.run(id);
          insert.run(id, json, checksum(id, json));
          for (const dep of deps) edge.run(id, dep);
        }
      }).immediate();
      for (const entry of entries) entry.completeUnsafe(Exit.void);
    }).pipe(Effect.retry({ while: busy, schedule: Schedule.recurs(2) })),
  );
}

const load = Effect.fn("tenet.storage.cache.load")(
  function* (resolver: ReturnType<typeof reads>, id: K.Digest, requested?: K.Key) {
    const raw = yield* Effect.request(new Load({ id }), resolver);
    if (!raw) return null;
    const row = yield* decode(RecordRow, raw);
    if (checksum(id, row.json) !== row.checksum) return null;
    const record = yield* decode(MemoText, yield* inflate(row.json));
    const key = record.key ?? requested;
    if (!key || K.queryId(key) !== id) return null;
    return yield* decode(K.Memo, { ...record, key });
  },
  (effect) =>
    effect.pipe(
      Effect.catchTag("StorageCorruptError", () => Effect.succeed(null)),
      Effect.mapError(persistence),
    ),
);

const replace = Effect.fn("tenet.storage.cache.replace")(function* (
  resolver: ReturnType<typeof writes>,
  id: K.Digest,
  memo: K.Memo,
) {
  // The lookup already supplies the entire key, including large input file lists.
  const { key, ...contents } = memo;
  const inline = JSON.stringify(key).length <= 4096;
  if (!inline && K.queryId(key) !== id) return;
  const json = yield* compress(yield* encode(MemoText, inline ? memo : contents));
  if (json.length > 512 * 1024) return;
  const deps = memo.deps.map((dep) => K.queryId(dep.key));
  yield* Effect.request(new Replace({ id, json, deps }), resolver);
}, Effect.mapError(persistence));

const dependents = Effect.fn("tenet.storage.cache.dependents")(function* (
  db: Database,
  id: K.Digest,
) {
  const rows = yield* sql(() =>
    db.query("SELECT memo FROM memo_deps WHERE dep = ? ORDER BY memo").all(id),
  );
  return (yield* decode(Edges, rows)).map((row) => row.memo);
}, Effect.mapError(persistence));

export function cache(db: Database): K.PersistenceAdapter {
  // Keep space for execution results. Large graphs stay in the snapshot runtime.
  const reader = reads(db);
  let remaining = 1024 * 1024;
  const counted = new Set<K.Digest>();
  function charge(id: K.Digest, memo: K.Memo | null) {
    if (!memo || counted.has(id)) return;
    counted.add(id);
    remaining -= 1024 + memo.deps.length * 384;
  }
  const transient = (name?: string) =>
    remaining <= 0 && (name?.startsWith("graph.") || name === "mechanical.embedded");
  const writer = writes(db);
  return {
    load: (id, key) => {
      if (!counted.has(id) && transient(key?.name)) return Effect.succeed(null);
      return load(reader, id, key).pipe(Effect.tap((memo) => Effect.sync(() => charge(id, memo))));
    },
    replace: (id, memo) => {
      if (!counted.has(id) && transient(memo.key.name)) return Effect.void;
      charge(id, memo);
      return replace(writer, id, memo);
    },
    dependents: (id) => dependents(db, id),
  };
}
