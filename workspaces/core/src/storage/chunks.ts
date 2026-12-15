import type { Database } from "bun:sqlite";
import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { compress, inflate } from "./blocks.ts";
import { decode, sql } from "./errors.ts";

const Chunk = Schema.Struct({ data: Schema.String, address: K.Digest, checksum: K.Digest });
const limit = 16 * 1024 ** 2;

function address(data: string) {
  return K.hashBytes(Buffer.from(data));
}

function checksum(key: K.Digest, digest: K.Digest) {
  return K.fingerprint(["batch/1", key, digest]);
}

const read = Effect.fn("tenet.storage.chunk.read")(
  function* (db: Database, key: K.Digest) {
    const raw = yield* sql(() =>
      db
        .query(
          "SELECT data,address,checksum FROM query_batches JOIN query_chunks USING(address) WHERE id=?",
        )
        .get(key),
    );
    if (!raw) return null;
    const chunk = yield* decode(Chunk, raw);
    if (
      chunk.data.length > limit ||
      checksum(key, chunk.address) !== chunk.checksum ||
      address(chunk.data) !== chunk.address
    )
      return null;
    return yield* inflate(chunk.data);
  },
  Effect.orElseSucceed(() => null),
);

const write = Effect.fn("tenet.storage.chunk.write")(
  function* (db: Database, key: K.Digest, text: string) {
    const data = yield* compress(text);
    if (data.length > limit) return;
    const digest = address(data);
    yield* sql(() =>
      db
        .transaction(() => {
          db.query(
            "INSERT INTO query_chunks VALUES (?,?) ON CONFLICT(address) DO UPDATE SET data=excluded.data WHERE data<>excluded.data",
          ).run(digest, data);
          db.query("INSERT OR REPLACE INTO query_batches VALUES (?,?,?)").run(
            key,
            digest,
            checksum(key, digest),
          );
        })
        .immediate(),
    );
  },
  (effect) => Effect.ignore(effect),
);

export function chunks(db: Database): K.Chunks {
  return { read: (key) => read(db, key), write: (key, text) => write(db, key, text) };
}

export function pruneChunks(db: Database, budget: number) {
  return sql(() => {
    db.query(`DELETE FROM query_batches WHERE rowid IN (
      SELECT seq FROM (
        SELECT b.rowid AS seq,sum(length(c.data)+256) OVER (ORDER BY b.rowid DESC) AS bytes
        FROM query_batches b JOIN query_chunks c USING(address)
      ) WHERE bytes > ?
    )`).run(budget);
    db.run("DELETE FROM query_chunks WHERE address NOT IN (SELECT address FROM query_batches)");
  });
}
