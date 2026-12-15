import { constants, type Stats } from "node:fs";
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

export function io<A>(path: string, operation: () => Promise<A>) {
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
  return yield* regularFile(path, name, info);
});

function same(a: Stats, b: Stats) {
  return (
    a.dev === b.dev &&
    a.ino === b.ino &&
    a.mode === b.mode &&
    a.size === b.size &&
    a.ctimeMs === b.ctimeMs &&
    a.mtimeMs === b.mtimeMs
  );
}

function exceedsLimit(stat: Stats, limit: number) {
  return stat.size > limit || stat.nlink !== 1;
}

const validateGenerated = Effect.fnUntraced(function* (path: string, name: string, stat: Stats) {
  if (
    !same(stat, yield* io(path, () => lstat(name))) ||
    name !== (yield* io(path, () => realpath(name)))
  )
    return yield* new SnapshotInvalidError({ message: "Changed generated input: " + path });
});

export function regularFile(path: string, name: string, info: Stats, limit?: number) {
  return Effect.scoped(
    Effect.gen(function* () {
      const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
      const handle = yield* Effect.acquireRelease(
        io(path, () => open(name, flags)),
        (handle) =>
          io(path, () => handle.close()).pipe(Effect.catch((error) => Effect.logError(error))),
      );
      const stat = yield* io(path, () => handle.stat());
      if (!stat.isFile() || !same(info, stat))
        return yield* new SnapshotInvalidError({ message: "Invalid or changed file: " + path });
      if (limit && exceedsLimit(stat, limit))
        return yield* new SnapshotInvalidError({
          message: "Oversized or linked generated input: " + path,
        });
      const data = limit
        ? yield* io(path, async () => {
            const buffer = Buffer.alloc(stat.size + 1);
            const { bytesRead } = await handle.read(buffer);
            return buffer.subarray(0, bytesRead);
          })
        : yield* io(path, () => handle.readFile());
      if (data.length !== stat.size || !same(stat, yield* io(path, () => handle.stat())))
        return yield* new SnapshotInvalidError({ message: "Changed during capture: " + path });
      if (limit) yield* validateGenerated(path, name, stat);
      return file(data, stat.mode & 0o111 ? "executable" : "file");
    }),
  );
}

export function workingTree(root: string, git?: Git) {
  return Effect.gen(function* () {
    const listing = git ? yield* git.paths() : { paths: yield* unversioned(root), tracked: null };
    const seen = new Set<string>();
    const paths = yield* Effect.forEach(listing.paths, (raw) => uniquePath(raw, seen));
    const rows = yield* Effect.forEach(
      paths.sort(),
      (path) =>
        read(root, path).pipe(
          Effect.catchTag("SnapshotNotFoundError", () => Effect.succeed(undefined)),
          Effect.map((item) => ({ path, item })),
        ),
      { concurrency: 12 },
    );
    const tree = new Map<string, File>();
    for (const { path, item } of rows) if (item) tree.set(path, item);
    return { tree, tracked: listing.tracked };
  });
}
