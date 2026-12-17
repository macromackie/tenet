import { posix } from "node:path";
import { Effect } from "effect";
import { linkTarget } from "./paths.ts";
import type { Tree } from "./inputs.ts";
import { type Alias, resolveTarget } from "./resolve-alias.ts";
import { SnapshotInvalidError } from "./errors.ts";

const authority =
  /(?:^|\/)(?:\.contracts|\.git|\.github|\.gitattributes|\.gitmodules|\.tenet|node_modules|tenet\.toml|package\.json|Cargo\.toml|pyproject\.toml|package-boundaries\.json)(?:\/|$)/iu;
const inside = (root: string, path: string) => path === root || path.startsWith(root + "/");
function unsafe(path: string) {
  return new SnapshotInvalidError({ message: "Unsupported symlink: " + path });
}

// Directory descent and link traversal must form one acyclic graph, including sibling links.
function cyclic(dirs: Iterable<string>, links: ReadonlyMap<string, Alias>) {
  const edges = new Map<string, string[]>();
  const count = new Map<string, number>();
  function edge(parent: string, child: string) {
    edges.getOrInsertComputed(parent, () => []).push(child);
    count.set(child, (count.get(child) ?? 0) + 1);
  }
  for (const dir of dirs) if (dir !== ".") edge(posix.dirname(dir), dir);
  for (const [path, link] of links) if (link.directory) edge(posix.dirname(path), link.target);
  const queue = ["."];
  for (const dir of queue) {
    for (const child of edges.get(dir) ?? []) {
      const n = (count.get(child) ?? 0) - 1;
      count.set(child, n);
      if (!n) queue.push(child);
    }
  }
  return queue.length !== count.size + 1;
}

function ambiguous(paths: Iterable<string>) {
  const names = new Map<string, string>();
  for (const path of paths) {
    const key = path.normalize("NFC").toLowerCase();
    if (names.getOrInsert(key, path) !== path) return path;
  }
  return;
}

function allowed(
  path: string,
  target: string,
  directory: boolean,
  tree: Tree,
  restricted: string[],
  generated: readonly string[],
) {
  if (authority.test(path) || authority.test(target)) return false;
  if (!directory && !tree.has(target)) return false;
  if (directory && restricted.some((file) => inside(target, file))) return false;
  return !generated.some((file) => inside(target, file) || inside(path, file));
}
const linkInputs = Effect.fnUntraced(function* (tree: Tree) {
  const targets = new Map<string, string>();
  const directoriesOnly = new Set<string>();
  for (const [path, { entry, data }] of tree) {
    if (entry.mode !== "symlink") continue;
    const { target, directoryOnly } = yield* linkTarget(path, data);
    targets.set(path, target);
    if (directoryOnly) directoriesOnly.add(path);
  }
  return { targets, directoriesOnly };
});

export const aliases = Effect.fnUntraced(function* (
  tree: Tree,
  directories: ReadonlyMap<string, ReadonlySet<string>>,
  generated: readonly string[] = [],
) {
  const { targets, directoriesOnly } = yield* linkInputs(tree);
  const links = new Map<string, Alias>();
  if (!targets.size) return links;
  const collision = ambiguous([...tree.keys(), ...directories.keys(), ...generated]);
  if (collision) return yield* unsafe(collision);
  const restricted = [...tree.keys()].filter((p) => authority.test(p));
  for (const path of targets.keys()) {
    const target = resolveTarget(path, targets);
    if (!target) return yield* unsafe(path);
    const directory = directories.has(target);
    if (directoriesOnly.has(path) && !directory) return yield* unsafe(path);
    if (!allowed(path, target, directory, tree, restricted, generated)) return yield* unsafe(path);
    links.set(path, Object.freeze({ target, directory }));
  }
  if (cyclic(directories.keys(), links)) return yield* unsafe("directory cycle");
  return links;
});
