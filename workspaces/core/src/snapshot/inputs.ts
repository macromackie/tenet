import { Effect, Schema } from "effect";
import { hashBytes, type Digest } from "./digest.ts";
import { SnapshotInvalidError, SnapshotMissingBlobError } from "./errors.ts";
import { type Entry, type Member, Path, type Snapshot } from "./model.ts";
import { aliases } from "./aliases.ts";
import { canonical, register, listing, explicitMatches, type Alias } from "./resolve-alias.ts";
import { manifest } from "./manifest.ts";

export type File = { entry: Entry; data: Uint8Array };
export type Tree = ReadonlyMap<string, File>;

type Auxiliary = ReadonlyMap<string, File | null>;
type Origin = {
  tracked?: ReadonlySet<string> | null;
  auxiliary?: Auxiliary;
  declarations?: readonly string[];
};
const trees = new WeakMap<Snapshot, Origin & { tree: Tree; repo: string }>();
export function content(view: Snapshot) {
  const data = trees.get(view);
  return data
    ? Effect.succeed(data)
    : Effect.fail(new SnapshotInvalidError({ message: "Expected a captured snapshot" }));
}

export function file(data: Uint8Array, mode: Entry["mode"]): File {
  return { entry: Object.freeze({ hash: hashBytes(data), mode }), data };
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

function readBytes(repo: string, blobs: ReadonlyMap<Digest, Uint8Array>) {
  return Effect.fn("tenet.snapshot.bytes")(function* (hash: Digest) {
    yield* Effect.annotateCurrentSpan({ repo, hash, mode: "bytes" });
    const data = blobs.get(hash);
    if (!data)
      return yield* new SnapshotMissingBlobError({
        message: `Unknown snapshot digest: ${hash}`,
      });
    return new Uint8Array(data);
  });
}

const globAll = new Bun.Glob("**/*");
function membership(tree: Tree, links: ReadonlyMap<string, Alias>) {
  const paths = [...tree.keys()].filter((p) => !links.get(p)?.directory).sort();
  const all = Object.freeze(paths.filter((path) => globAll.match(path)));
  return (pattern: string) => {
    if (pattern === "**/*") return all;
    const glob = new Bun.Glob(pattern);
    const ordinary = paths.filter((path) => glob.match(path));
    const visible = explicitMatches(links, paths, pattern, glob);
    return visible.length ? ordinary.concat(visible).sort() : ordinary;
  };
}

const projectMembers = Effect.fnUntraced(function* (tree: Tree, origin: Origin) {
  const combined = new Map(tree);
  const items: Member[] = [];
  for (const [path, { entry }] of tree) items.push({ path, lane: "ordinary", entry });
  for (const [path, item] of origin.auxiliary ?? []) {
    if (tree.has(path))
      return yield* new SnapshotInvalidError({ message: "Duplicate path: " + path });
    items.push({ path, lane: "generated", entry: item?.entry ?? null });
    if (item) combined.set(path, item);
  }
  if (origin.auxiliary?.size) yield* directories(combined);
  return { combined, items };
});
export const snapshot = Effect.fnUntraced(function* (
  repo: string,
  tree: Tree,
  origin: Origin = {},
) {
  const children = yield* directories(tree);
  const links = yield* aliases(tree, children, origin.declarations);
  const { combined, items } = yield* projectMembers(tree, origin);
  const blobs = new Map<Digest, Uint8Array>();
  for (const { data, entry } of combined.values()) blobs.set(entry.hash, data);
  const frozen = manifest(items);
  register(frozen, links);
  const glob = membership(tree, links);
  const view: Snapshot = {
    id: frozen.id,
    manifest: frozen,
    bytes: readBytes(repo, blobs),
    file: (path) => (tree.get(path) ?? tree.get(canonical(path, links)))?.entry ?? null,
    list: (path) => listing(children, links, path),
    glob,
    projectedFile: (path) =>
      (combined.get(path) ?? tree.get(canonical(path, links)))?.entry ?? null,
    projectedGlob: combined.size === tree.size ? glob : membership(combined, links),
  };
  trees.set(view, { ...origin, tree, repo });
  return Object.freeze(view);
});

type Substitution = { path: string; entry: Entry | null; from: Snapshot };
function valid(sub: Substitution) {
  const { from, path, entry } = sub;
  const source = from.file(path);
  if (!Schema.is(Path)(path) || entry?.mode === "symlink") return false;
  if (from.manifest.members.some((m) => m.path === path && m.lane === "generated")) return false;
  return source?.hash === entry?.hash && source?.mode === entry?.mode;
}
export const project = Effect.fn("tenet.snapshot.project")(function* (
  view: Snapshot,
  substitutions: readonly Substitution[],
) {
  const original = yield* content(view);
  const tree = new Map(original.tree);
  const seen = new Set<string>();
  for (const { path, entry, from } of substitutions) {
    if ((yield* content(from)).repo !== original.repo)
      return yield* new SnapshotInvalidError({
        message: "Substitution belongs to another repository",
      });
    if (!valid({ path, entry, from }) || seen.has(path) || original.auxiliary?.has(path))
      return yield* new SnapshotInvalidError({ message: "Invalid substitution: " + path });
    seen.add(path);
    if (!entry) {
      tree.delete(path);
      continue;
    }
    const item = file(yield* from.bytes(entry.hash), entry.mode);
    if (item.entry.hash !== entry.hash)
      return yield* new SnapshotMissingBlobError({ message: "Corrupt substitution: " + path });
    tree.set(path, item);
  }
  return yield* snapshot(original.repo, tree, original);
});
