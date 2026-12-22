import * as fs from "node:fs";
import { constants, type Stats } from "node:fs";
import { lstat, open, readdir, realpath } from "node:fs/promises";
import { dirname, join } from "node:path";
import { Effect } from "effect";
import {
  SnapshotIoError,
  SnapshotNotFoundError,
  SnapshotInvalidError,
  type SnapshotError,
} from "./errors.ts";
import { extendRules, ignored, type Rule } from "./ignore.ts";
import { gitPaths } from "./git.ts";
import { file, type File, type Tree } from "./inputs.ts";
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

function unversioned(root: string) {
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

function ordinary(name: string, path: string, prior?: File) {
  const parent = dirname(name);
  if (fs.realpathSync.native(parent) !== parent)
    return new SnapshotInvalidError({ message: "Symlink parent: " + path });
  const info = fs.lstatSync(name);
  if (info.isDirectory()) return;
  if (info.isSymbolicLink()) return file(fs.readlinkSync(name, "buffer"), "symlink");
  if (!info.isFile()) return new SnapshotInvalidError({ message: "Unsupported file: " + path });
  return captureRegular(name, path, info, prior);
}

function readBytes(fd: number, size: number) {
  if (size > 1024 * 1024) return fs.readFileSync(fd);
  const buffer = Buffer.allocUnsafe(size + 1);
  let offset = 0;
  do {
    const n = fs.readSync(fd, buffer, offset, buffer.length - offset, null);
    if (!n) break;
    offset += n;
  } while (offset < size);
  return buffer.subarray(0, offset);
}

function captureRegular(name: string, path: string, info: Stats, prior?: File) {
  const fd = fs.openSync(name, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  using handle = {
    [Symbol.dispose]() {
      fs.closeSync(fd);
    },
  };
  void handle;
  const stat = fs.fstatSync(fd);
  if (!stat.isFile() || !same(info, stat))
    return new SnapshotInvalidError({ message: "Invalid or changed file: " + path });
  const data = readBytes(fd, stat.size);
  if (data.length !== stat.size || !same(stat, fs.fstatSync(fd)))
    return new SnapshotInvalidError({ message: "Changed during capture: " + path });
  const mode = stat.mode & 0o111 ? "executable" : "file";
  if (prior?.entry.mode === mode && data.equals(prior.data)) return prior;
  return file(data, mode);
}

function read(root: string, path: string, prior?: File) {
  return Effect.try({
    try: () => ordinary(join(root, path), path, prior),
    catch: (cause) =>
      missing(cause)
        ? new SnapshotNotFoundError({ message: "Path not found: " + path, cause })
        : new SnapshotIoError({ message: "Cannot read " + path, cause }),
  }).pipe(
    Effect.flatMap((item) =>
      item instanceof SnapshotInvalidError ? Effect.fail(item) : Effect.succeed(item),
    ),
  );
}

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
  let closeFailure: SnapshotError | undefined;
  return Effect.scoped(
    Effect.gen(function* () {
      const flags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK;
      const handle = yield* Effect.acquireRelease(
        io(path, () => open(name, flags)),
        (handle) =>
          io(path, () => handle.close()).pipe(
            Effect.catch((error) =>
              Effect.sync(() => {
                closeFailure = error;
              }),
            ),
          ),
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
  ).pipe(
    Effect.flatMap((item) => (closeFailure ? Effect.fail(closeFailure) : Effect.succeed(item))),
  );
}

export function sameTree(tree: Tree, prior: Tree) {
  return tree.size === prior.size && [...tree].every(([path, file]) => prior.get(path) === file);
}

const validatePaths = Effect.fnUntraced(function* (paths: string[], prior: Tree) {
  const seen = new Set<string>();

  for (const path of paths) {
    const key = path.normalize("NFC");
    if (prior.has(path) && !seen.has(key)) seen.add(key);
    else yield* uniquePath(path, seen);
  }
});

export function workingTree({
  root,
  versioned,
  prior,
  initial,
}: {
  root: string;
  versioned: boolean;
  prior: Tree;
  initial?: Effect.Success<ReturnType<typeof gitPaths>> | undefined;
}) {
  return Effect.gen(function* () {
    const listing = versioned
      ? (initial ?? (yield* gitPaths(root)))
      : { paths: yield* unversioned(root), tracked: null, index: null };
    const paths = listing.paths;
    yield* validatePaths(paths, prior);
    const tree = new Map<string, File>();
    for (const path of paths.sort()) {
      const item = yield* read(root, path, prior.get(path)).pipe(
        Effect.catchTag("SnapshotNotFoundError", () => Effect.succeed(undefined)),
      );
      if (!item) continue;
      if (
        item.entry.mode === "symlink" &&
        !listing.tracked?.has(path) &&
        /(?:^|\/)bazel-[^/]+$/u.test(path)
      )
        continue;
      tree.set(path, item);
    }
    return { tree, tracked: listing.tracked, index: listing.index };
  });
}
