import type { Dirent } from "node:fs";
import { mkdir, readdir, readlink, realpath, symlink } from "node:fs/promises";
import { dirname, join, relative } from "node:path";
import { Effect } from "effect";
import { io } from "./errors.ts";

export function entries(dir: string) {
  return io(() => readdir(dir, { withFileTypes: true })).pipe(
    Effect.map((items) => items.sort((a, b) => (a.name < b.name ? -1 : 1))),
  );
}

type Package = { item: Dirent; key: string; workspace?: string };
type PackageScope = { children: Package[]; key: string };

function members(pkg: Package | PackageScope) {
  return "children" in pkg ? pkg.children : [pkg];
}

const workspaceTarget = Effect.fnUntraced(function* (
  host: string,
  root: string,
  key: string,
  item: Dirent,
): Effect.fn.Return<Package> {
  if (!item.isSymbolicLink()) return { key, item };
  const resolved = yield* io(() => realpath(join(host, key))).pipe(
    Effect.catch(() => Effect.succeed(null)),
  );
  if (!resolved) return { key, item };
  const local = relative(host, resolved);
  if (!local.startsWith("..") && !local.startsWith("/")) return { key, item };
  const workspace = relative(root, resolved);
  if (!workspace || workspace.startsWith("..") || workspace.startsWith("/")) return { key, item };
  return { key, item, workspace };
});

const inspect = Effect.fnUntraced(function* (host: string, root: string) {
  const packages: (Package | PackageScope)[] = [];
  for (const item of yield* entries(host)) {
    const key = item.name;
    if (key.startsWith("@") && item.isDirectory()) {
      const children = yield* Effect.forEach(yield* entries(join(host, key)), (child) =>
        workspaceTarget(host, root, join(key, child.name), child),
      );
      packages.push({ key, children });
    } else {
      packages.push(yield* workspaceTarget(host, root, key, item));
    }
  }
  return packages;
});

export const linkTopology = Effect.fnUntraced(function* (host: string, root: string) {
  const hash = new Bun.CryptoHasher("sha256");
  for (const pkg of yield* inspect(host, root)) {
    for (const { key, item, workspace } of members(pkg)) {
      if (workspace) hash.update(JSON.stringify(["workspace", key, workspace]));
      else if (item.isSymbolicLink()) {
        const target = yield* io(() => readlink(join(host, key)));
        hash.update(JSON.stringify(["link", key, target]));
      } else hash.update(JSON.stringify(["entry", key, item.isDirectory() ? "dir" : "file"]));
    }
  }
  return hash.digest("hex");
});

function redirected(pkg: Package | PackageScope) {
  return members(pkg).some(({ workspace }) => workspace !== undefined);
}

export const mountReadOnlyLink = Effect.fnUntraced(function* (
  tree: string,
  root: string | undefined,
  path: string,
  host: string,
) {
  const destination = join(tree, path);
  const packages = root ? yield* inspect(host, root) : [];
  if (!packages.some(redirected)) return yield* io(() => symlink(host, destination));
  yield* io(() => mkdir(dirname(destination), { recursive: true }));
  yield* io(() => mkdir(destination));
  for (const pkg of packages) {
    if (!redirected(pkg)) {
      yield* io(() => symlink(join(host, pkg.key), join(destination, pkg.key)));
      continue;
    }
    if ("children" in pkg) yield* io(() => mkdir(join(destination, pkg.key)));
    for (const { key, workspace } of members(pkg)) {
      const target = workspace ? join(tree, workspace) : join(host, key);
      yield* io(() => symlink(target, join(destination, key)));
    }
  }
});
