import { posix } from "node:path";
import { Effect, Schema, SchemaGetter } from "effect";
import { invalid, SnapshotInvalidError } from "./errors.ts";

export function excluded(path: string): boolean {
  return path.split("/").some((part) => part === ".git" || part === ".tenet");
}

export function normalize(raw: string) {
  return (
    raw
      .split("/")
      .filter((part) => part && part !== ".")
      .join("/") || "."
  );
}

export const Directory = Schema.String.check(
  Schema.makeFilter((raw) => {
    if (!raw.isWellFormed() || /[\0\\]|^\//u.test(raw))
      return "Expected a repository-relative POSIX path";
    const path = normalize(raw);
    if (path.split("/").includes("..") || excluded(path) || /^[A-Za-z]:/u.test(path)) {
      return "Invalid repository path";
    }
    return true;
  }),
).pipe(
  Schema.decode({
    decode: SchemaGetter.transform(normalize),
    encode: SchemaGetter.transform(normalize),
  }),
);

export const FilePath = Directory.check(
  Schema.makeFilter((path) => path !== "." || "Expected a file path"),
);
const filePath = Schema.decodeUnknownEffect(FilePath);

export function uniquePath(raw: string, seen: Set<string>) {
  return Effect.gen(function* () {
    const path = yield* filePath(raw).pipe(Effect.mapError(invalid));
    if (seen.has(path))
      return yield* new SnapshotInvalidError({ message: `Duplicate file: ${path}` });
    seen.add(path);
    return path;
  });
}

export function linkTarget(path: string, bytes: Uint8Array) {
  return Effect.gen(function* () {
    const text = yield* decode(bytes);
    if (!text || posix.isAbsolute(text) || posix.normalize(text) !== text.replace(/^\.\//u, "")) {
      return yield* new SnapshotInvalidError({ message: `Unsupported symlink: ${path}` });
    }
    return yield* filePath(posix.join(posix.dirname(path), text)).pipe(Effect.mapError(invalid));
  });
}

export function decode(bytes: Uint8Array) {
  return Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => new SnapshotInvalidError({ message: "Invalid UTF-8", cause }),
  });
}
