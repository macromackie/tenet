import { constants } from "node:fs";
import { lstat, open, readdir, readlink, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import {
  SnapshotIoError,
  SnapshotNotFoundError,
  SnapshotInvalidError,
  type SnapshotError,
} from "./errors.ts";
import { extendRules, ignored, type Rule } from "./ignore.ts";
import type { Git } from "./git.ts";
import { file, type File } from "./inputs.ts";
import { decode, excluded, uniquePath } from "./paths.ts";

function missing(error: unknown): boolean {
  return (
    error instanceof Error &&
    "code" in error &&
    (error.code === "ENOENT" || error.code === "ENOTDIR")
  );
}

function io<A>(path: string, operation: () => Promise<A>) {
  return Effect.tryPromise({
    try: operation,
    catch: (cause) =>
      missing(cause)
        ? new SnapshotNotFoundError({ message: `Path not found: ${path}`, cause })
        : new SnapshotIoError({ message: `Cannot read ${path}: ${String(cause)}`, cause }),
  });
}

export function repository(root: string) {
  return io(root, () => realpath(root));
}

export function hasGit(root: string) {
  return Effect.gen(function* () {
    const path = join(root, ".git");
    const marker = yield* io(path, () => lstat(path)).pipe(
      Effect.catchTag("SnapshotNotFoundError", () => Effect.succeed(null)),
    );
    if (marker?.isSymbolicLink())
      return yield* new SnapshotInvalidError({ message: "Unexpected .git symlink" });
    return marker !== null;
  });
}

function localRules(root: string, parent: string, inherited: Rule[]) {
  return Effect.gen(function* () {
    const item = yield* read(root, join(parent, ".gitignore"));
    if (!item || item.entry.mode === "symlink") return inherited;
    return yield* extendRules(yield* decode(item.data), parent, inherited);
  });
}

export function unversioned(root: string) {
  return Effect.gen(function* () {
    const paths: string[] = [];
    function* walk(parent: string, inherited: Rule[]): Effect.fn.Return<void, SnapshotError> {
      const dir = join(root, parent);
      const entries = yield* Effect.forEach(yield* io(dir, () => readdir(dir, "buffer")), decode);
      const rules = entries.includes(".gitignore")
        ? yield* localRules(root, parent, inherited)
        : inherited;
      for (const name of entries) {
        const path = join(parent, name);
        if (excluded(path) || name === "node_modules") continue;
        const directory = (yield* io(path, () => lstat(join(root, path)))).isDirectory();
        if (ignored(rules, path, name, directory)) continue;
        if (directory) yield* walk(path, rules);
        else paths.push(path);
      }
    }
    yield* walk("", []);
    return paths;
  });
}

const read = Effect.fn("tenet.snapshot.read")(function* (root: string, path: string) {
  yield* Effect.annotateCurrentSpan({ repo: root, path, mode: "read" });
  const name = join(root, path);
  const parent = yield* io(path, () => realpath(dirname(name)));
  if (parent !== dirname(name))
    return yield* new SnapshotInvalidError({ message: `Symlink parent: ${path}` });
  const info = yield* io(path, () => lstat(name));
  if (info.isDirectory()) return;
  if (info.isSymbolicLink())
    return file(yield* io(path, () => readlink(name, "buffer")), "symlink");
  if (!info.isFile())
    return yield* new SnapshotInvalidError({ message: `Unsupported file: ${path}` });
  return yield* Effect.scoped(
    Effect.gen(function* () {
      const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
      const handle = yield* Effect.acquireRelease(
        io(path, () => open(name, flags)),
        (handle) =>
          io(path, () => handle.close()).pipe(Effect.catch((error) => Effect.logError(error))),
      );
      const stat = yield* io(path, () => handle.stat());
      if (!stat.isFile())
        return yield* new SnapshotInvalidError({ message: `Invalid file: ${path}` });
      const data = yield* io(path, () => handle.readFile());
      return file(data, stat.mode & 0o111 ? "executable" : "file");
    }),
  );
});

export function workingTree(root: string, git?: Git) {
  return Effect.gen(function* () {
    const paths = yield* git ? git.paths() : unversioned(root);
    const tree = new Map<string, File>();
    const seen = new Set<string>();
    for (const raw of paths) {
      const path = yield* uniquePath(raw, seen);
      const item = yield* read(root, path).pipe(
        Effect.catchTag("SnapshotNotFoundError", () => Effect.succeed(undefined)),
      );
      if (item) tree.set(path, item);
    }
    return tree;
  });
}
