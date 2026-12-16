import { posix } from "node:path";
import { Effect, type Schema } from "effect";
import { fingerprint } from "../snapshot/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { describe, metadata } from "./metadata.ts";
import { GraphInvalidError } from "./errors.ts";
import type { GraphIssue, GraphWarning, PackageNode } from "./model.ts";
import { grouped, issue } from "./issues.ts";
import { classifyFileRole } from "./roles.ts";
import { within, contents } from "./inputs.ts";
import { ecosystemOf } from "./package-identity.ts";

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
  path: string,
  gaps: string[],
  schema: Schema.ConstraintDecoder<T>,
) {
  return Effect.gen(function* () {
    const source = yield* contents(view, path, gaps);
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

function hasLocalSource(view: Snapshot, root: string) {
  const paths = view.glob("**/{package.json,*.ts,*.tsx,*.mts,*.cts}");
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
}

function privateHost(view: Snapshot, root: string, workspaces: boolean) {
  if (!workspaces && !view.file(posix.join(root, "pnpm-workspace.yaml"))) return false;
  return !hasLocalSource(view, root);
}

function unique(names: readonly string[]) {
  return [...new Set(names)].sort();
}

const manifestNode = Effect.fnUntraced(function* (
  view: Snapshot,
  manifest: string,
  gaps: string[],
) {
  const source = yield* contents(view, manifest, gaps);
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
  const resolve = (entry: string) => posix.join(root, entry).replace(/\/$/u, "");
  const paths = entries.map(resolve);
  const bin = "bin" in data ? data.bin.map(resolve) : [];
  if ([...paths, ...bin].some((p) => !repoPath(p) || p === ".")) {
    gaps.push(manifest + ": invalid package metadata");
    return null;
  }
  const id = name ?? root;
  const node: PackageNode = {
    id,
    ecosystem: ecosystemOf(manifest),
    digest: fingerprint(source),
    ...details(data),
    root,
    manifest,
    entries: [...new Set(paths)],
    bin: unique(bin),
    private: data.private,
    dependencies: unique(dependencies),
    runtimeDependencies: unique(data.runtimeDependencies),
    devDependencies: unique(data.devDependencies),
    isPrivateHost: data.private && privateHost(view, root, data.workspaces),
  };
  return { node, members };
});

function checkMembers(
  manifest: string,
  members: readonly string[],
  all: readonly string[],
  issues: GraphIssue[],
  warnings: GraphWarning[],
) {
  const at = { path: manifest, line: 1, column: 1 };
  for (const member of new Set(members)) {
    if (member.startsWith("!")) continue;
    const pattern = posix.join(posix.dirname(manifest), member, posix.basename(manifest));
    if (/[*?]|\{[^{}]*\}|\[[^\]]+\]/u.test(member)) {
      const glob = new Bun.Glob(pattern);
      if (!all.some((p) => glob.match(p)))
        warnings.push({ kind: "empty_workspace_glob", path: manifest, pattern: member });
      continue;
    }
    if (all.includes(pattern)) continue;
    const missing = issue(at, "ownership", "missing workspace member " + member);
    const memberRoot = posix.dirname(pattern);
    if (memberRoot === "." || !repoPath(memberRoot)) issues.push(missing);
    else issues.push({ ...missing, memberRoot });
  }
}

export const discover = Effect.fnUntraced(function* (view: Snapshot, root: string) {
  const all = view.glob("**/{package.json,Cargo.toml,pyproject.toml}");
  const value: PackageNode[] = [];
  const issues: GraphIssue[] = [];
  const warnings: GraphWarning[] = [];
  for (const path of all) {
    if (!within(root, path)) continue;
    const gaps: string[] = [];
    const result = yield* manifestNode(view, path, gaps);
    if (result) {
      value.push(result.node);
      yield* Effect.try({
        try: () => checkMembers(path, result.members, all, issues, warnings),
        catch: (cause) =>
          new GraphInvalidError({ message: path + ": invalid workspace pattern", cause }),
      });
    }
    for (const gap of gaps) {
      const detail = gap.startsWith(path + ": ") ? gap.slice(path.length + 2) : gap;
      issues.push(issue({ path, line: 1, column: 1 }, "ownership", detail));
    }
  }
  const result = { value, ...grouped(issues) };
  return warnings.length ? { ...result, warnings } : result;
});

function details(data: Effect.Success<ReturnType<typeof describe>>) {
  const extra = "exports" in data && data.exports ? { exports: data.exports } : {};
  return {
    manifestDependencies: unique(
      "manifestDependencies" in data ? data.manifestDependencies : data.runtimeDependencies,
    ),
    virtual: "virtual" in data && data.virtual,
    ...extra,
    peerDependencies: "peerDependencies" in data ? data.peerDependencies : [],
    optionalDependencies: "optionalDependencies" in data ? data.optionalDependencies : [],
    buildDependencies: "buildDependencies" in data ? data.buildDependencies : [],
  };
}
