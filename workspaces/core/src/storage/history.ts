import { openBlock, compress, inflate } from "./blocks.ts";
import { lstatSync } from "node:fs";
import type { Database } from "bun:sqlite";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { Effect, Schema } from "effect";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { project, SummaryText, type VerifiedRun } from "./advisory.ts";
import { corrupt, decode, encode, io, sql, type StorageError } from "./errors.ts";
import { checkDirectories, directory, readText, RunId, runId } from "./files.ts";
import type { Publication } from "./runs.ts";
import { objectPath, references, objectFile, type ObjectFiles } from "./objects.ts";
import { exists, readIndex, transaction } from "./sqlite.ts";

const Row = Schema.Struct({ id: RunId, manifest: K.Digest });
const Cached = Schema.Struct({ json: Schema.String, checksum: Schema.String });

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
  const data = yield* openBlock(text, bytes, files);
  const sealed = yield* E.restore(data.bytes, data.meta, (key) =>
    Effect.succeed(data.objects.get(key)),
  ).pipe(Effect.mapError((cause) => corrupt(cause.message, cause)));
  if (sealed.report.run !== id || sealed.objects.size !== data.objects.size)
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

// Immutable files can skip decoding while their publication and file identities match.
const signature = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  id: string,
  manifest: K.Digest,
) {
  const refs = yield* references(db, id);
  const dir = join(base, "runs", id);
  yield* checkDirectories(base);
  if (!(yield* directory(dir))) return yield* corrupt("Missing run");
  const paths = [
    join(dir, "report.json"),
    join(dir, "manifest.json"),
    ...refs.map(({ digest }) => objectPath(base, digest)),
  ];
  return yield* io(() => {
    const hash = new Bun.CryptoHasher("sha256").update("advisory-v2").update(id).update(manifest);
    for (const path of paths) {
      const stat = lstatSync(path, { bigint: true });
      hash.update(
        JSON.stringify([path, String(stat.ino), String(stat.ctimeNs), String(stat.size)]),
      );
    }
    return hash.digest("hex");
  });
});

const captureRecent = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  published?: Publication,
) {
  const rows = yield* windowRows(db);
  const cached = yield* exists(db, "SELECT 1 FROM sqlite_schema WHERE name = 'advisories'");
  const shared: ObjectFiles = new Map();
  const capture = Effect.fnUntraced(function* (row: unknown) {
    const { id, manifest } = yield* decode(Row, row);
    const source = yield* signature(db, base, id, manifest);
    const entry = cached
      ? yield* sql(() => db.query("SELECT json, checksum FROM advisories WHERE run = ?").get(id))
      : null;
    const run = yield* cachedRun(source, entry);
    if (run?.run === id) return { source, run };
    if (published?.sealed.report.run === id && published.digest === manifest)
      return { source, sealed: published.sealed };
    return { source, data: yield* snapshot(db, base, row, shared) };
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
    return yield* decode(SummaryText, yield* inflate(json));
  },
  Effect.catch(() => Effect.succeed(null)),
);

type Update = { run: string; json: string; checksum: string };

type Candidate = NonNullable<Effect.Success<ReturnType<typeof captureRecent>>["data"][number]>;
const advisory = Effect.fnUntraced(function* (candidate: Candidate, updates: Update[]) {
  if (candidate.run) return candidate.run;
  const sealed = candidate.sealed ?? (yield* restore(candidate.data));
  const run = yield* project(sealed);
  const json = yield* compress(yield* encode(SummaryText, run));
  updates.push({ run: run.run, json, checksum: checksum(candidate.source, json) });
  return run;
});

export const recent = Effect.fn("tenet.storage.recent")(function* (
  connection: Database | null,
  base: string,
  published?: Publication,
) {
  const load = (db: Database) => transaction(db, captureRecent(db, base, published), true);
  const captured = yield* connection ? load(connection) : readIndex(base, load);
  const runs: VerifiedRun[] = [];
  const updates: Update[] = [];
  if (!captured) return { runs, rows: [], updates };
  // A damaged run cannot support advice, but other runs can still qualify.
  for (const candidate of captured.data) {
    if (!candidate) continue;
    const verified = yield* advisory(candidate, updates).pipe(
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
