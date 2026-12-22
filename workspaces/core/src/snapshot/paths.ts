import { posix } from "node:path";
import { Effect, Schema, SchemaGetter } from "effect";
import { invalid, SnapshotInvalidError } from "./errors.ts";

export function excluded(path: string): boolean {
  return /(?:^|\/)\.(?:git|tenet)(?:\/|$)/iu.test(path);
}

export function normalize(raw: string) {
  if (raw && !/(?:^|\/)\.?(?:\/|$)/u.test(raw)) return raw;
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
    if (/(?:^|\/)\.\.(?:\/|$)/u.test(path) || excluded(path) || /^[A-Za-z]:/u.test(path)) {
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
    const key = path.normalize("NFC");
    if (raw !== path || seen.has(key))
      return yield* new SnapshotInvalidError({ message: `Duplicate file: ${path}` });
    seen.add(key);
    return path;
  });
}

export function linkTarget(path: string, bytes: Uint8Array) {
  return Effect.gen(function* () {
    const text = yield* decode(bytes);
    if (
      !text ||
      /[\p{Cc}\\]|^[A-Za-z]:/u.test(text) ||
      posix.isAbsolute(text) ||
      posix.normalize(text) !== text.replace(/^\.\//u, "")
    ) {
      return yield* new SnapshotInvalidError({ message: `Unsupported symlink: ${path}` });
    }
    const parts = path.split("/").slice(0, -1);
    for (const part of text.split("/")) {
      if (part === "." || !part) continue;
      if (part !== "..") parts.push(part);
      else if (!parts.pop())
        return yield* new SnapshotInvalidError({ message: "Escaping symlink: " + path });
    }
    const target = yield* filePath(parts.join("/")).pipe(Effect.mapError(invalid));
    return { target, directoryOnly: text.endsWith("/") };
  });
}

export function decode(bytes: Uint8Array) {
  return Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true, ignoreBOM: true }).decode(bytes),
    catch: (cause) => new SnapshotInvalidError({ message: "Invalid UTF-8", cause }),
  });
}

const reserved =
  /^(?:node_modules|\.git|\.hg|\.svn|\.tenet|\.contracts|\.github|\.yarn|\.pnpm|\.config|scripts|checks|mise-tasks)$/iu;
const control =
  /(?:^|[.-])(?:config|tsconfig|jsconfig|package|manifest|lock|lockfile|tenet|policy|check)(?:[.-]|$)/iu;
export const GeneratedPath = Schema.String.check(
  Schema.makeFilter((path) => {
    const parts = path.split("/");
    const name = parts.at(-1) ?? "";
    return (
      (Schema.is(FilePath)(path) &&
        normalize(path) === path &&
        !/[*?{[\]}\p{Cc}:]/u.test(path) &&
        /\.(?:[cm]?[jt]s|[jt]sx)$/u.test(name) &&
        !parts.some((part) => reserved.test(part)) &&
        !control.test(name)) ||
      "Invalid generated source path " + path
    );
  }),
);

export function ambiguous(path: string) {
  return new SnapshotInvalidError({ message: "Ambiguous generated input " + path });
}

export const generatedPaths = Effect.fnUntraced(function* (
  paths: readonly string[],
  known: Iterable<string>,
) {
  const validated = yield* Schema.decodeUnknownEffect(
    Schema.Array(GeneratedPath).check(Schema.isUnique()),
  )(paths).pipe(Effect.mapError(invalid));
  const names = new Map<string, string>();
  for (const path of validated) {
    const key = path.normalize("NFC").toLowerCase();
    const prior = names.get(key);
    if (prior && prior !== path) return yield* ambiguous(path);
    names.set(key, path);
  }
  for (const path of known) {
    const declaration = names.get(path.normalize("NFC").toLowerCase());
    if (declaration && declaration !== path) return yield* ambiguous(path);
  }
  return [...validated].sort();
});
