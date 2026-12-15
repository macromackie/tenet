import { posix } from "node:path";
import { Effect, type Schema } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { describe, metadata } from "./metadata.ts";
import { GraphInvalidError } from "./errors.ts";
import type { PackageNode } from "./index.ts";
import { classifyFileRole } from "./roles.ts";
import { within, contents } from "./inputs.ts";

const manifests = ["package.json", "pyproject.toml", "Cargo.toml"];

export function* ancestors(path: string) {
  let dir = path;
  while (true) {
    yield dir;
    if (dir === ".") break;
    dir = posix.dirname(dir);
  }
}

export function config<T>(
  view: Snapshot,
  read: Reader,
  path: string,
  gaps: string[],
  schema: Schema.ConstraintDecoder<T>,
) {
  return Effect.gen(function* () {
    const source = yield* contents(view, read, path, gaps);
    if (source === null) return null;
    return yield* metadata(path, source, schema).pipe(
      Effect.catch((error) => {
        gaps.push(error.message);
        return Effect.succeed(null);
      }),
    );
  });
}

export function repoPath(path: string) {
  return (
    !posix.isAbsolute(path) &&
    !/^([A-Za-z]:)|[\0\\]/u.test(path) &&
    !path.split("/").some((part) => ["..", ".git", ".tenet"].includes(part)) &&
    path.isWellFormed()
  );
}

const hasLocalSource = Effect.fnUntraced(function* (view: Snapshot, read: Reader, root: string) {
  const paths = yield* read.get(view.glob, "**/{package.json,*.ts,*.tsx,*.mts,*.cts}");
  const members = new Set(
    paths
      .filter((path) => posix.basename(path) === "package.json")
      .map((path) => posix.dirname(path)),
  );
  for (const path of paths) {
    if (!within(root, path) || path.endsWith(".json")) continue;
    if (classifyFileRole(posix.relative(root, path)) !== "production") continue;
    for (const dir of ancestors(posix.dirname(path))) {
      if (dir === root) return true;
      if (members.has(dir)) break;
    }
  }
  return false;
});

const privateHost = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  root: string,
  workspaces: boolean,
) {
  if (!workspaces && !(yield* read.get(view.file, posix.join(root, "pnpm-workspace.yaml"))))
    return false;
  return !(yield* hasLocalSource(view, read, root));
});

function unique(names: readonly string[]) {
  return [...new Set(names)].sort();
}

const manifestNode = Effect.fnUntraced(function* (
  view: Snapshot,
  read: Reader,
  manifest: string,
  gaps: string[],
  all?: readonly string[],
) {
  const source = yield* contents(view, read, manifest, gaps);
  if (source === null) return null;
  const data = yield* describe(manifest, source).pipe(
    Effect.catch((error) => {
      gaps.push(error.message);
      return Effect.succeed(null);
    }),
  );
  if (!data) return null;
  const { name, dependencies, entries, members } = data;
  const root = posix.dirname(manifest);
  if (all)
    yield* Effect.try({
      try: () => checkMembers(manifest, members, all, gaps),
      catch: (cause) =>
        new GraphInvalidError({ message: manifest + ": invalid workspace pattern", cause }),
    });
  const paths = entries.map((entry) => posix.join(root, entry).replace(/\/$/u, ""));
  if (paths.some((p) => !repoPath(p) || p === ".")) {
    gaps.push(manifest + ": invalid package metadata");
    return null;
  }
  const id = name ?? root;
  return {
    id,
    root,
    manifest,
    entries: [...new Set(paths)],
    dependencies: unique(dependencies),
    runtimeDependencies: unique(data.runtimeDependencies),
    devDependencies: unique(data.devDependencies),
    isPrivateHost: data.private && (yield* privateHost(view, read, root, data.workspaces)),
  };
});

function checkMembers(
  manifest: string,
  members: readonly string[],
  all: readonly string[],
  gaps: string[],
) {
  for (const member of members) {
    if (member.startsWith("!")) continue;
    const pattern = posix.join(posix.dirname(manifest), member, posix.basename(manifest));
    const glob = new Bun.Glob(pattern);
    if (!all.some((p) => glob.match(p)))
      gaps.push(manifest + ": missing workspace member " + member);
  }
}

export const discover = Effect.fnUntraced(function* (view: Snapshot, read: Reader, root: string) {
  const all = yield* read.get(view.glob, "**/{package.json,Cargo.toml,pyproject.toml}");
  const value: PackageNode[] = [];
  const gaps: string[] = [];
  for (const path of all) {
    if (!within(root, path)) continue;
    const node = yield* manifestNode(view, read, path, gaps, all);
    if (node) value.push(node);
  }
  return { value, gaps };
});

export const ownerOf = Effect.fnUntraced(function* (view: Snapshot, read: Reader, path: string) {
  const gaps: string[] = [];
  const preferred = path.endsWith(".py")
    ? "pyproject.toml"
    : path.endsWith(".rs")
      ? "Cargo.toml"
      : "package.json";
  const names = [preferred, ...manifests.filter((m) => m !== preferred)];
  for (const dir of ancestors(path)) {
    for (const name of names) {
      const manifest = posix.join(dir, name);
      if (yield* read.get(view.exists, manifest)) {
        const value = yield* manifestNode(view, read, manifest, gaps);
        return { value, gaps };
      }
    }
  }
  return { value: null, gaps };
});
