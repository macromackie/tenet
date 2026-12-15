import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Effect, Schema } from "effect";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { project, SummaryText, type VerifiedRun } from "./advisory.ts";
import { corrupt, decode, encode, sql, type StorageError } from "./errors.ts";
import { checkDirectories, directory, readText, RunId, runId } from "./files.ts";
import type { Publication } from "./runs.ts";
import { objectPath, references, objectFile, type ObjectFiles } from "./objects.ts";
import { exists, readIndex, transaction } from "./sqlite.ts";

const Row = Schema.Struct({ id: RunId, manifest: K.Digest });
const Cached = Schema.Struct({ json: Schema.String, checksum: Schema.String });
const JsonText = Schema.fromJsonString(K.Json);

const snapshot = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  raw: unknown,
  shared: ObjectFiles = new Map(),
) {
  const { id, manifest } = yield* decode(Row, raw);
  yield* checkDirectories(base);
  const path = join(base, "runs", id);
  if (!(yield* directory(path))) return yield* corrupt("Missing run directory");
  const bytes = yield* readText(join(path, "report.json"));
  const text = yield* readText(join(path, "manifest.json"));
  const files: ObjectFiles = new Map();
  for (const { digest } of yield* references(db, id)) {
    let file = shared.get(digest);
    if (!file) {
      const data = yield* readText(objectPath(base, digest));
      file = objectFile(data);
      shared.set(digest, file);
    }
    files.set(digest, file);
  }
  return { id, bytes, text, manifest, files };
});

type Snapshot = Effect.Success<ReturnType<typeof snapshot>>;

const restore = Effect.fnUntraced(function* ({ id, bytes, text, manifest, files }: Snapshot) {
  if (K.fingerprint(text) !== manifest) return yield* corrupt("Manifest checksum mismatch");
  const meta = yield* decode(Schema.fromJsonString(E.Manifest), text);
  const sealed = yield* E.restore(bytes, meta, (key) =>
    decode(JsonText, files.get(key)?.text),
  ).pipe(Effect.mapError((cause) => corrupt(cause.message, cause)));
  if (sealed.report.run !== id || sealed.objects.size !== files.size)
    return yield* corrupt("Run index mismatch");
  return sealed;
});

export const read = Effect.fn("tenet.storage.read")(
  function* (connection: Database | null, base: string, run: string | null) {
    if (run !== null) yield* runId(run);
    const load = (db: Database) =>
      transaction(
        db,
        Effect.gen(function* () {
          const row = yield* sql(() =>
            run === null
              ? db.query("SELECT id, manifest FROM runs ORDER BY seq DESC LIMIT 1").get()
              : db.query("SELECT id, manifest FROM runs WHERE id = ?").get(run),
          );
          return row ? yield* snapshot(db, base, row) : null;
        }),
        true,
      );
    const data = yield* connection ? load(connection) : readIndex(base, load);
    return data ? yield* restore(data) : null;
  },
  (effect, ...[, , run]) =>
    effect.pipe(
      Effect.mapError((cause) =>
        cause._tag === "StorageCorruptError"
          ? corrupt("Run integrity error for " + (run ?? "latest"), cause)
          : cause,
      ),
    ),
);

function windowRows(db: Database) {
  return sql(() => db.query("SELECT id, manifest FROM runs ORDER BY seq DESC LIMIT 20").all());
}

// The cache binds the serialized projection to the exact bytes verified by restore.
// Sorted, fixed-width digest pairs also detect removed or substituted index entries.
function signature({ id, manifest, bytes, text, files }: Snapshot) {
  const hash = new Bun.CryptoHasher("sha256");
  hash.update("advisory-v1").update(id).update(manifest);
  hash.update(Bun.SHA256.hash(bytes)).update(Bun.SHA256.hash(text));
  for (const [key, file] of files) hash.update(key).update(file.hash);
  return hash.digest("hex");
}

const captureRecent = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  shared: ObjectFiles,
) {
  const rows = yield* windowRows(db);
  const cached = yield* exists(db, "SELECT 1 FROM sqlite_schema WHERE name = 'advisories'");
  const capture = Effect.fnUntraced(function* (row: unknown) {
    const data = yield* snapshot(db, base, row, shared);
    const entry = cached
      ? yield* sql(() =>
          db.query("SELECT json, checksum FROM advisories WHERE run = ?").get(data.id),
        )
      : null;
    return { data, entry };
  });
  const data = yield* Effect.forEach(rows, (row) =>
    capture(row).pipe(Effect.catch(() => Effect.succeed(null))),
  );
  return { rows, data };
});

function checksum(source: string, json: string) {
  return new Bun.CryptoHasher("sha256").update(source).update(json).digest("hex");
}

const cachedRun = Effect.fnUntraced(
  function* (source: string, entry: unknown) {
    if (!entry) return null;
    const { json, checksum: expected } = yield* decode(Cached, entry);
    if (checksum(source, json) !== expected) return null;
    return yield* decode(SummaryText, json);
  },
  Effect.catch(() => Effect.succeed(null)),
);

type Update = { run: string; json: string; checksum: string };

const advisory = Effect.fnUntraced(function* (
  data: Snapshot,
  entry: unknown,
  updates: Update[],
  published?: Publication,
) {
  const source = signature(data);
  const cached = yield* cachedRun(source, entry);
  if (cached?.run === data.id) return cached;
  const sealed = published && matches(data, published) ? published.sealed : yield* restore(data);
  const run = yield* project(sealed);
  const json = yield* encode(SummaryText, run);
  updates.push({ run: data.id, json, checksum: checksum(source, json) });
  return run;
});

function matches(data: Snapshot, { sealed, manifest, digest, files }: Publication) {
  if (data.id !== sealed.report.run || data.manifest !== digest || data.text !== manifest)
    return false;
  if (data.bytes !== sealed.bytes || data.files.size !== files.size) return false;
  for (const key of files.keys()) if (!data.files.has(key)) return false;
  return true;
}

export const recent = Effect.fn("tenet.storage.recent")(function* (
  connection: Database | null,
  base: string,
  published?: Publication,
) {
  const load = (db: Database) =>
    transaction(db, captureRecent(db, base, new Map(published?.files)), true);
  const captured = yield* connection ? load(connection) : readIndex(base, load);
  const runs: VerifiedRun[] = [];
  const updates: Update[] = [];
  if (!captured) return { runs, rows: [], updates };
  // A damaged run cannot support advice, but other runs can still qualify.
  for (const candidate of captured.data) {
    if (!candidate) continue;
    const verified = yield* advisory(candidate.data, candidate.entry, updates, published).pipe(
      Effect.catch(() => Effect.succeed(null)),
    );
    if (verified) runs.push(verified);
  }
  return { runs, rows: captured.rows, updates };
});

export function ifCurrent(
  db: Database,
  rows: readonly unknown[],
  updates: Update[],
  write: Effect.Effect<void, StorageError>,
) {
  return transaction(
    db,
    Effect.gen(function* () {
      if (!isDeepStrictEqual(rows, yield* windowRows(db))) return;
      yield* sql(() => {
        const save = db.query(
          "INSERT OR REPLACE INTO advisories(run,json,checksum) VALUES (?,?,?)",
        );
        for (const u of updates) save.run(u.run, u.json, u.checksum);
      });
      yield* write;
    }),
  );
}
