import { Effect, Schema } from "effect";
import * as K from "../kernel/index.ts";
import {
  invalid,
  type SnapshotError,
  SnapshotInvalidError,
  SnapshotMissingBlobError,
} from "./errors.ts";
import { Entry, type Snapshot } from "./model.ts";
import { Directory, FilePath, linkTarget } from "./paths.ts";

export type File = { entry: Entry; data: Uint8Array };
export type Tree = ReadonlyMap<string, File>;

const trees = new WeakMap<Snapshot, { tree: Tree; host: K.Digest; repo: string }>();

export function content(view: Snapshot) {
  const data = trees.get(view);
  return data
    ? Effect.succeed(data)
    : Effect.fail(new SnapshotInvalidError({ message: "Expected a captured snapshot" }));
}

export function file(data: Uint8Array, mode: Entry["mode"]): File {
  return { entry: Object.freeze({ hash: K.hashBytes(data), mode }), data };
}

const Membership = Schema.Array(FilePath).check(
  Schema.makeFilter((paths) => {
    for (const [index, path] of paths.entries()) {
      const previous = paths[index - 1];
      if (previous !== undefined && previous >= path) return "Unordered snapshot paths";
    }
    return true;
  }),
);

function input<O extends K.Json>(
  repo: string,
  name: string,
  pathSchema: Schema.ConstraintDecoder<string>,
  output: Schema.ConstraintDecoder<O>,
  lookup: (path: string) => O,
): K.Query<string, O, SnapshotError> {
  const parse = K.decodeSchema(pathSchema);
  const validate = K.decodeSchema(output);
  const query: K.Query<string, O, SnapshotError> = {
    name: `snapshot.${name}`,
    version: 1,
    kind: "input",
    input: parse,
    output: (raw) => Effect.map(validate(raw), (value) => Object.freeze(value)),
    evaluate: Effect.fn(`tenet.snapshot.${name}`)(function* (...[, raw]: [K.Reader, string]) {
      const path = yield* parse(raw).pipe(Effect.mapError(invalid));
      yield* Effect.annotateCurrentSpan({ repo, path, mode: name });
      return yield* Effect.try({
        try: () => lookup(path),
        catch: (cause) => new SnapshotInvalidError({ message: `Invalid ${name}: ${path}`, cause }),
      });
    }),
  };
  return Object.freeze(query);
}

function directories(tree: Tree) {
  return Effect.gen(function* () {
    const children = new Map<string, Set<string>>([[".", new Set()]]);
    for (const path of tree.keys()) {
      let parent = ".";
      for (const part of path.split("/")) {
        if (tree.has(parent))
          return yield* new SnapshotInvalidError({ message: `File used as directory: ${parent}` });
        const child = parent === "." ? part : `${parent}/${part}`;
        const members = children.get(parent) ?? new Set<string>();
        members.add(child);
        children.set(parent, members);
        parent = child;
      }
    }
    return children;
  });
}

function validateLinks(tree: Tree) {
  return Effect.gen(function* () {
    for (const [path, { entry, data }] of tree) {
      if (entry.mode !== "symlink") continue;
      const target = tree.get(yield* linkTarget(path, data));
      if (!target || target.entry.mode === "symlink") {
        return yield* new SnapshotInvalidError({ message: `Unsupported symlink: ${path}` });
      }
    }
  });
}

function readBytes(repo: string, blobs: ReadonlyMap<K.Digest, Uint8Array>) {
  return Effect.fn("tenet.snapshot.bytes")(function* (hash: K.Digest) {
    yield* Effect.annotateCurrentSpan({ repo, hash, mode: "bytes" });
    const data = blobs.get(hash);
    if (!data)
      return yield* new SnapshotMissingBlobError({
        message: `Unknown snapshot digest: ${hash}`,
      });
    return new Uint8Array(data);
  });
}

export function snapshot(repo: string, files: Tree, host?: K.Digest) {
  return Effect.gen(function* () {
    const paths = [...files.keys()].sort();
    const tree = new Map<string, File>();
    const blobs = new Map<K.Digest, Uint8Array>();
    const manifest: [string, Entry][] = [];
    for (const path of paths) {
      const item = files.get(path);
      if (!item) return yield* new SnapshotInvalidError({ message: `Missing entry: ${path}` });
      tree.set(path, item);
      manifest.push([path, item.entry]);
      blobs.set(item.entry.hash, item.data);
    }
    const children = yield* directories(tree);
    yield* validateLinks(tree);
    const view: Snapshot = {
      id: K.fingerprint(manifest),
      file: input(
        repo,
        "file",
        FilePath,
        Schema.NullOr(Entry),
        (path) => tree.get(path)?.entry ?? null,
      ),
      exists: input(
        repo,
        "exists",
        Directory,
        Schema.Boolean,
        (path) => tree.has(path) || children.has(path),
      ),
      list: input(repo, "list", Directory, Membership, (path) =>
        Object.freeze([...(children.get(path) ?? [])].sort()),
      ),
      glob: input(repo, "glob", FilePath, Membership, (pattern) => {
        const glob = new Bun.Glob(pattern);
        return Object.freeze(paths.filter((path) => glob.match(path)));
      }),
      bytes: readBytes(repo, blobs),
    };
    trees.set(view, { tree, repo, host: host ?? view.id });
    return Object.freeze(view);
  });
}

export const bind = Effect.fn("tenet.snapshot.bind")(function* (
  view: Snapshot,
  rt: K.QueryRuntime,
): Effect.fn.Return<void, SnapshotError> {
  yield* Effect.annotateCurrentSpan({ repo: trees.get(view)?.repo ?? view.id, mode: "bind" });
  yield* rt.register(view.file).pipe(Effect.mapError(invalid));
  yield* rt.register(view.exists).pipe(Effect.mapError(invalid));
  yield* rt.register(view.list).pipe(Effect.mapError(invalid));
  yield* rt.register(view.glob).pipe(Effect.mapError(invalid));
});
