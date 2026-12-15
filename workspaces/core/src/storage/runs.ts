import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { join } from "node:path";
import { isDeepStrictEqual } from "node:util";
import { pack } from "./blocks.ts";
import { Effect, Scope } from "effect";
import * as E from "../evidence/index.ts";
import * as K from "../kernel/index.ts";
import { corrupt, encode, invalid, io, sql, StorageInvalidError } from "./errors.ts";
import { checkDirectories, descriptor, directory, entry, runId } from "./files.ts";
import { type ObjectFiles, writeObject } from "./objects.ts";
import {
  invalidateSummary,
  discard,
  index,
  intent,
  type Intent,
  ObjectKeys,
  withRecovery,
} from "./recovery.ts";
import { active, checkOwner, reserve, type Writer } from "./sessions.ts";
import { exists, transaction } from "./sqlite.ts";

const validate = Effect.fnUntraced(function* (run: E.Sealed) {
  yield* runId(run.report.run);
  if (run.report.schema !== "tenet.check/2") return yield* invalid("Legacy seals are read-only");
  const known = E.verifiedSeal(run);
  if (known) return known;
  for (const key of run.objects.keys())
    if (!K.isDigest(key)) return yield* invalid("Invalid object digest");
  // Restore checks the hash of every referenced proof, dependency list and policy excerpt.
  const sealed = yield* E.restore(run.bytes, run.manifest, (key) =>
    Effect.succeed(run.objects.get(key)),
  ).pipe(
    Effect.mapError(
      (cause) =>
        new StorageInvalidError({
          message: "Invalid seal or object digest: " + cause.message,
          cause,
        }),
    ),
  );
  if (!isDeepStrictEqual(sealed.report, run.report) || sealed.objects.size !== run.objects.size)
    return yield* invalid("Run does not match sealed evidence");
  return sealed;
});

const move = Effect.fnUntraced(function* (
  base: string,
  pending: Intent,
  bytes: string,
  manifest: string,
  session: string | null,
) {
  const path = join(base, "runs", pending.stage);
  const target = join(base, "runs", pending.id);
  const tracing = yield* directory(target);
  yield* io(() => {
    // Renaming the trace directory keeps the open append handle valid through publication.
    if (tracing) fs.renameSync(target, path);
    else fs.mkdirSync(path, { mode: 0o700 });
    fs.writeFileSync(join(path, "report.json"), bytes, { flush: true, flag: "wx" });
    fs.writeFileSync(join(path, "manifest.json"), manifest, { flush: true, flag: "wx" });
    if (session) fs.renameSync(session, join(path, "pi"));
    fs.renameSync(path, target);
  });
});

const prepare = Effect.fnUntraced(function* (writer: Writer, sealed: E.Sealed) {
  const { db, base } = writer;
  const id = sealed.report.run;
  const packed = yield* pack(sealed);
  const { manifest, bytes } = packed;
  const objects = yield* encode(ObjectKeys, [packed.key]);
  const stage = ".tmp-" + randomUUID();
  const digest = K.fingerprint(manifest);
  const report = K.fingerprint(bytes);
  const session = yield* withRecovery(
    db,
    base,
    Effect.gen(function* () {
      yield* checkOwner(writer, id);
      const path = yield* active(base, id);
      yield* sql(() =>
        db
          .query("INSERT INTO pending_publications VALUES (?, ?, ?, ?, ?, ?)")
          .run(id, stage, report, digest, objects, Number(path !== null)),
      );
      return path;
    }),
  );
  return { stage, session, manifest, digest, packed };
});

const commit = Effect.fnUntraced(function* (writer: Writer, sealed: E.Sealed) {
  const { db, base } = writer;
  const { stage, session, manifest, digest, packed } = yield* prepare(writer, sealed);
  const write = Effect.gen(function* () {
    const pending = yield* intent(db);
    // Another writer can recover an empty intent between transactions.
    if (pending?.stage !== stage) return null;
    yield* checkDirectories(base);
    const files: ObjectFiles = new Map();
    files.set(packed.key, yield* writeObject(base, packed.key, packed.value));
    yield* move(base, pending, packed.bytes, manifest, session);
    const overlay = sealed.report.schema === "tenet.check/2" && !!sealed.report.overlay;
    yield* invalidateSummary(base, overlay);
    yield* index(db, pending, overlay);
    return { sealed, files, manifest, digest };
  });
  const rollback = Effect.gen(function* () {
    const pending = yield* intent(db);
    yield* checkDirectories(base);
    if (pending?.stage === stage) yield* discard(db, base, pending, false);
  });
  return yield* transaction(db, write).pipe(
    Effect.catchCause((cause) =>
      Effect.andThen(transaction(db, rollback), Effect.failCause(cause)),
    ),
  );
}, Effect.uninterruptible);

export const publish = Effect.fn("tenet.storage.publish")(function* (
  writer: Writer,
  run: E.Sealed,
) {
  const sealed = yield* validate(run);
  for (;;) {
    const result = yield* commit(writer, sealed);
    if (result) return result;
  }
});
export type Publication = Effect.Success<ReturnType<typeof publish>>;

export type RunSpanSink = (span: K.SpanRecord) => void;

const openTrace = Effect.fnUntraced(function* (writer: Writer, id: string) {
  const { base, db } = writer;
  const target = join(base, "runs", id);
  if (yield* exists(db, "SELECT 1 FROM runs WHERE id = ?", id)) {
    if (!(yield* directory(target))) return yield* corrupt("Missing run directory");
  } else {
    yield* checkOwner(writer, id);
    yield* reserve(writer, id);
    yield* directory(target, true);
  }
  const path = join(target, "traces.jsonl");
  const info = yield* entry(path);
  if (info && (!info.isFile() || info.nlink !== 1)) return yield* corrupt("Invalid trace file");
  const { O_WRONLY, O_APPEND, O_CREAT, O_NOFOLLOW, O_NONBLOCK } = fs.constants;
  return yield* descriptor(path, O_WRONLY | O_APPEND | O_CREAT | O_NOFOLLOW | O_NONBLOCK);
});

export const createRunSpanSink = Effect.fn("tenet.storage.createRunSpanSink")(function* (
  writer: Writer,
  id: string,
) {
  yield* runId(id);
  const scope = yield* Effect.scope;
  const file = yield* withRecovery(
    writer.db,
    writer.base,
    Scope.provide(openTrace(writer, id), scope),
  );
  let closed = false;
  const pending: K.SpanRecord[] = [];
  const flush = () =>
    io(() => {
      const spans = pending.splice(0);
      if (spans.length) fs.writeFileSync(file, spans.map(K.encodeSpanLine).join(""));
    }).pipe(Effect.catch((error) => Effect.logWarning("Cannot append local spans", error)));
  yield* Effect.addFinalizer(() =>
    Effect.sync(() => {
      closed = true;
    }).pipe(Effect.andThen(flush())),
  );
  // The kernel ends spans synchronously. A trace failure must never fail a completed operation.
  const sink: RunSpanSink = (span) => {
    if (closed) return;
    pending.push(span);
    if (pending.length >= 128 || span.parentSpanId === null || span.status !== "ok")
      Effect.runSync(flush());
  };
  return sink;
});
