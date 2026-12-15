import type { Database } from "bun:sqlite";
import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";
import { Effect, Schema, Scope } from "effect";
import { corrupt, decode, invalid, io, sql, type StorageError } from "./errors.ts";
import { descriptor, directory, traceOnly, runId, RunId, temporary } from "./files.ts";
import { withRecovery } from "./recovery.ts";
import { exists, readIndex, usedRun } from "./sqlite.ts";

const published = Effect.fnUntraced(function* (db: Database, base: string, id: string) {
  if (!(yield* exists(db, "SELECT 1 FROM runs WHERE id = ?", id))) return null;
  const retired = yield* exists(db, "SELECT 1 FROM sqlite_schema WHERE name = 'retired_sessions'");
  if (retired && (yield* exists(db, "SELECT 1 FROM retired_sessions WHERE id = ?", id)))
    return null;
  const runs = join(base, "runs");
  const run = join(runs, id);
  const pi = join(run, "pi");
  for (const path of [base, runs, run, pi]) if (!(yield* directory(path))) return null;
  return pi;
});

export const sessionPath = Effect.fn("tenet.storage.sessionPath")(
  function* (db: Database | null, base: string, id: string) {
    yield* runId(id);
    if (db) return yield* published(db, base, id);
    return yield* readIndex(base, (reader) => published(reader, base, id));
  },
  Effect.catchTag("StorageInvalidError", () => Effect.succeed(null)),
);

const copyFile = Effect.fnUntraced(function* (source: string, target: string, buffer: Buffer) {
  const { O_RDONLY, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  const input = yield* descriptor(source, O_RDONLY | O_NOFOLLOW | O_NONBLOCK);
  if (!(yield* io(() => fs.fstatSync(input))).isFile())
    return yield* corrupt("Invalid session file");
  const output = yield* descriptor(target, "wx");
  yield* io(() => {
    for (;;) {
      const size = fs.readSync(input, buffer);
      if (!size) break;
      fs.writeFileSync(output, buffer.subarray(0, size));
    }
  });
}, Effect.scoped);

function copyTree(
  source: string,
  target: string,
  buffer: Buffer,
): Effect.Effect<void, StorageError> {
  return Effect.gen(function* () {
    for (const name of yield* io(() => fs.readdirSync(source))) {
      const from = join(source, name);
      const to = join(target, name);
      const info = yield* io(() => fs.lstatSync(from));
      if (info.isDirectory()) {
        yield* io(() => fs.mkdirSync(to, { mode: 0o700 }));
        yield* copyTree(from, to, buffer);
      } else if (info.isFile()) yield* copyFile(from, to, buffer);
      else return yield* corrupt("Unexpected link or special file in session");
    }
  });
}

export type SessionCopy = { readonly directory: string };

export const copySession = Effect.fn("tenet.storage.copySession")(function* (
  base: string,
  id: string,
) {
  yield* runId(id);
  const scope = yield* Effect.scope;
  return yield* readIndex(base, (db) =>
    Effect.gen(function* () {
      const source = yield* published(db, base, id);
      if (!source) return null;
      const target = yield* Scope.provide(temporary(base, "tenet-ask-copy-"), scope);
      yield* copyTree(source, target, Buffer.alloc(64 * 1024));
      return { directory: target };
    }),
  );
});

const Owner = Schema.NullOr(
  Schema.Struct({
    id: RunId,
    token: Schema.String,
    pid: Schema.Int.check(Schema.isGreaterThan(0)),
  }),
);

function alive(pid: number) {
  return io(() => process.kill(pid, 0)).pipe(
    Effect.catch((error) => {
      const { cause } = error;
      if (cause instanceof Error && "code" in cause && cause.code === "ESRCH")
        return Effect.succeed(false);
      return Effect.fail(error);
    }),
  );
}

export type Writer = { db: Database; base: string; token: string };

export const sessionWriter = Effect.fnUntraced(function* (db: Database, base: string) {
  yield* withRecovery(db, base, Effect.void);
  return yield* Effect.acquireRelease(
    Effect.sync(() => ({ db, base, token: randomUUID() })),
    ({ token }) =>
      Effect.orDie(sql(() => db.query("DELETE FROM session_writers WHERE token = ?").run(token))),
  );
});

export const checkOwner = Effect.fnUntraced(function* ({ db, base, token }: Writer, id: string) {
  if (yield* usedRun(db, id)) return yield* invalid("Run ID already published: " + id);
  const path = join(base, "runs", id);
  if ((yield* directory(path)) && !(yield* traceOnly(path)))
    return yield* invalid("Run directory already exists");
  yield* checkLock(db, id, token);
});

const checkLock = Effect.fnUntraced(function* (db: Database, id: string, token: string) {
  const raw = yield* sql(() =>
    db.query("SELECT id, token, pid FROM session_writers WHERE id = ?").get(id),
  );
  const row = yield* decode(Owner, raw);
  if (row && (row.id !== id || (row.token !== token && (yield* alive(row.pid)))))
    return yield* invalid("Session already owned: " + id);
});

export function reserve({ db, token }: Writer, id: string) {
  return sql(() =>
    db.query("INSERT OR REPLACE INTO session_writers VALUES (?, ?, ?)").run(id, token, process.pid),
  );
}

export const active = Effect.fnUntraced(function* (base: string, id: string, create = false) {
  const sessions = join(base, "sessions");
  const path = join(sessions, id);
  if (!(yield* directory(sessions, create)) || !(yield* directory(path, create))) return null;
  return path;
});

export const sessionDirectory = Effect.fn("tenet.storage.sessionDirectory")(function* (
  writer: Writer,
  id: string,
) {
  yield* runId(id);
  return yield* withRecovery(
    writer.db,
    writer.base,
    Effect.gen(function* () {
      yield* checkOwner(writer, id);
      const path = yield* active(writer.base, id, true);
      if (!path) return yield* corrupt("Missing session directory");
      yield* reserve(writer, id);
      return path;
    }),
  );
});
