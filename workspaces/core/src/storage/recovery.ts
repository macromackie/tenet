import type { Database } from "bun:sqlite";
import * as fs from "node:fs";
import { join } from "node:path";
import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import { corrupt, decode, io, sql, type StorageError } from "./errors.ts";
import { checkDirectories, directory, entry, readText, remove, RunId, traceOnly } from "./files.ts";
import { summaryFile } from "./summary.ts";
import { matchesObject } from "./objects.ts";
import { usedRun, transaction } from "./sqlite.ts";

export const ObjectKeys = Schema.fromJsonString(
  Schema.Array(K.Digest).check(Schema.makeFilter((keys) => new Set(keys).size === keys.length)),
);
const Intent = Schema.Struct({
  id: RunId,
  stage: Schema.String.check(Schema.isPattern(/^\.tmp-[a-f0-9-]{36}$/u)),
  report: K.Digest,
  manifest: K.Digest,
  objects: ObjectKeys,
  session: Schema.Literals([0, 1]),
});
export type Intent = typeof Intent.Type;

export const intent = Effect.fnUntraced(function* (db: Database) {
  const row = yield* sql(() =>
    db.query("SELECT * FROM pending_publications ORDER BY rowid LIMIT 1").get(),
  );
  if (!row) return null;
  const pending = yield* decode(Intent, row);
  if (yield* usedRun(db, pending.id)) return yield* corrupt("Publication refers to a used run ID");
  return pending;
});

export function index(db: Database, { id, manifest, objects }: Intent, overlay: boolean) {
  return sql(() => {
    db.query("INSERT INTO runs (id, manifest) VALUES (?, ?)").run(id, manifest);
    db.query("INSERT OR REPLACE INTO summary_heads VALUES (?, ?)").run(Number(overlay), id);
    const link = db.query("INSERT INTO run_objects (run, digest) VALUES (?, ?)");
    for (const key of objects) link.run(id, key);
    db.query("DELETE FROM session_writers WHERE id = ?").run(id);
    db.query("DELETE FROM pending_publications WHERE id = ?").run(id);
  });
}

const complete = Effect.fnUntraced(
  function* (base: string, pending: Intent) {
    const { id, report, manifest, objects, session } = pending;
    const target = join(base, "runs", id);
    if (!(yield* entry(target))?.isDirectory()) return false;
    if (session && !(yield* entry(join(target, "pi")))?.isDirectory()) return false;
    if (K.fingerprint(yield* readText(join(target, "report.json"))) !== report) return false;
    if (K.fingerprint(yield* readText(join(target, "manifest.json"))) !== manifest) return false;
    for (const key of objects) if (!(yield* matchesObject(base, key))) return false;
    return true;
  },
  Effect.catchTag("StorageCorruptError", () => Effect.succeed(false)),
);

const restoreSession = Effect.fnUntraced(function* (base: string, id: string, pi: string) {
  const sessions = join(base, "sessions");
  yield* directory(sessions, true);
  const active = join(sessions, id);
  if (!(yield* directory(active))) yield* io(() => fs.renameSync(pi, active));
});

export const discard = Effect.fnUntraced(function* (
  db: Database,
  base: string,
  pending: Intent,
  interrupted: boolean,
) {
  const { id, stage } = pending;
  const target = join(base, "runs", id);
  for (const name of [id, stage]) {
    const path = join(base, "runs", name);
    if (!(yield* directory(path))) continue;
    // An intent may race with a live writer before it moves the trace directory.
    if (name === id && (yield* traceOnly(path))) continue;
    const pi = join(path, "pi");
    if (yield* directory(pi)) yield* restoreSession(base, id, pi);
    if ((yield* entry(join(path, "traces.jsonl")))?.isFile()) {
      yield* remove(join(path, "report.json"));
      yield* remove(join(path, "manifest.json"));
      if (name !== id) yield* io(() => fs.renameSync(path, target));
    } else yield* remove(path);
    if (interrupted) yield* sql(() => db.query("DELETE FROM session_writers WHERE id = ?").run(id));
  }
  yield* sql(() => db.query("DELETE FROM pending_publications WHERE id = ?").run(id));
});

export const invalidateSummary = Effect.fnUntraced(function* (base: string, overlay: boolean) {
  const path = join(base, summaryFile(overlay));
  if ((yield* entry(path))?.isFile()) yield* io(() => fs.unlinkSync(path));
});

export function withRecovery<A>(
  db: Database,
  base: string,
  action: Effect.Effect<A, StorageError>,
) {
  const attempt = transaction(
    db,
    Effect.gen(function* () {
      yield* checkDirectories(base);
      const pending = yield* intent(db);
      if (!pending) return { value: yield* action };
      if (yield* complete(base, pending)) {
        const path = join(base, "runs", pending.id, "manifest.json");
        const header = yield* decode(
          Schema.fromJsonString(Schema.JsonObject),
          yield* readText(path),
        );
        const overlay = header.overlay === true;
        yield* invalidateSummary(base, overlay);
        yield* index(db, pending, overlay);
      } else yield* discard(db, base, pending, true);
      return null;
    }),
  );
  // Commit recovery independently so a rejected writer cannot roll it back.
  return Effect.gen(function* () {
    for (;;) {
      const done = yield* attempt;
      if (done) return done.value;
    }
  });
}
