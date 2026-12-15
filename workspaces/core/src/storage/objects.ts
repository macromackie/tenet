import { blockDigest } from "./blocks.ts";
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { decode, encode, sql } from "./errors.ts";
import { readText, replaceFile } from "./files.ts";

export const Digests = Schema.Array(Schema.Struct({ digest: K.Digest }));
const JsonText = Schema.fromJsonString(K.Json);

export const references = Effect.fnUntraced(function* (db: Database, id: string) {
  const rows = yield* sql(() =>
    db.query("SELECT digest FROM run_objects WHERE run = ? ORDER BY digest").all(id),
  );
  return yield* decode(Digests, rows);
});

export function objectPath(base: string, digest: K.Digest) {
  return join(base, "objects", digest.slice(3));
}

function matchesText(text: string, key: K.Digest) {
  return decode(JsonText, text).pipe(
    Effect.flatMap(blockDigest),
    Effect.map((digest) => digest === key),
    Effect.catchTag("StorageCorruptError", () => Effect.succeed(false)),
  );
}

export const matchesObject = Effect.fnUntraced(function* (base: string, key: K.Digest) {
  return yield* readText(objectPath(base, key)).pipe(
    Effect.flatMap((text) => matchesText(text, key)),
    Effect.catchTag("StorageCorruptError", () => Effect.succeed(false)),
  );
});

export function objectFile(text: string) {
  return { text, hash: Bun.SHA256.hash(text, "hex") };
}

export type ObjectFiles = Map<K.Digest, ReturnType<typeof objectFile>>;

export const writeObject = Effect.fnUntraced(function* (
  base: string,
  key: K.Digest,
  value: K.Json,
) {
  const text = yield* encode(JsonText, value);
  const path = objectPath(base, key);
  const current = yield* readText(path).pipe(
    Effect.catchTag("StorageCorruptError", () => Effect.succeed(null)),
  );
  if (current === text) return objectFile(text);
  if (current !== null && (yield* matchesText(current, key))) return objectFile(current);
  yield* replaceFile(path, text);
  return objectFile(text);
});
