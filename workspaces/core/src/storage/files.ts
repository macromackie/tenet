import { randomUUID } from "node:crypto";
import * as fs from "node:fs";
import { tmpdir } from "node:os";
import { join, sep } from "node:path";
import { Effect, Schema } from "effect";
import { corrupt, invalid, io } from "./errors.ts";

export const RunId = Schema.String.check(
  Schema.isPattern(/^[A-Za-z0-9._-]{1,255}$/u),
  Schema.makeFilter((id) => id !== "." && id !== ".." && !id.startsWith(".tmp-")),
);

export function runId(id: string) {
  return Schema.is(RunId)(id) ? Effect.succeed(id) : Effect.fail(invalid("Invalid run ID"));
}

export const entry = (path: string) => io(() => fs.lstatSync(path, { throwIfNoEntry: false }));
export const remove = (path: string) => io(() => fs.rmSync(path, { recursive: true, force: true }));

export const directory = Effect.fnUntraced(function* (path: string, create = false) {
  const info = yield* entry(path);
  if (info?.isDirectory()) return true;
  if (info) return yield* corrupt("Invalid storage directory at " + path);
  if (!create) return false;
  yield* io(() => fs.mkdirSync(path, { mode: 0o700, recursive: true }));
  return true;
});

export const checkDirectories = Effect.fnUntraced(function* (base: string, create = false) {
  for (const path of [base, join(base, "runs"), join(base, "objects")]) {
    if (!(yield* directory(path, create))) return yield* corrupt("Missing storage directory");
  }
});

export const temporary = Effect.fnUntraced(function* (base: string, prefix: string) {
  const temp = yield* io(() => fs.realpathSync(tmpdir()));
  const storage = yield* io(() => fs.realpathSync(base));
  if (temp === storage || temp.startsWith(storage + sep))
    return yield* invalid("Temporary directory must be outside storage");
  return yield* Effect.acquireRelease(
    io(() => fs.mkdtempSync(join(tmpdir(), prefix))),
    (path) => Effect.orDie(remove(path)),
  );
});

export function descriptor(path: string, flags: number | string) {
  return Effect.acquireRelease(
    io(() => fs.openSync(path, flags, 0o600)),
    (fd) => Effect.orDie(io(() => fs.closeSync(fd))),
  );
}

export const readText = Effect.fnUntraced(function* (path: string) {
  if (!(yield* entry(path))?.isFile()) return yield* corrupt("Invalid evidence file");
  const bytes = yield* io(() => fs.readFileSync(path));
  return yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => corrupt("Invalid UTF-8", cause),
  });
});

export const replaceFile = Effect.fnUntraced(function* (path: string, text: string) {
  const temp = path + ".tmp-" + randomUUID();
  yield* io(() => {
    fs.writeFileSync(temp, text, { flag: "wx", mode: 0o600 });
    fs.renameSync(temp, path);
  }).pipe(Effect.ensuring(Effect.orDie(io(() => fs.rmSync(temp, { force: true })))));
});

export const traceOnly = Effect.fnUntraced(function* (path: string) {
  const names = yield* io(() => fs.readdirSync(path));
  if (names.length !== 1 || names[0] !== "traces.jsonl") return false;
  if (!(yield* entry(join(path, "traces.jsonl")))?.isFile())
    return yield* corrupt("Invalid trace file");
  return true;
});
