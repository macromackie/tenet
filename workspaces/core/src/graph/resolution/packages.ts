import { posix } from "node:path";
import { Effect, type Schema } from "effect";
import { fingerprint, type Snapshot } from "../../snapshot/index.ts";
import { describe, metadata } from "./node-manifest.ts";
import type { GraphIssue, GraphWarning, PackageNode, PackageKey } from "../syntax/file-schema.ts";
import { grouped, issue, GraphInvalidError } from "../syntax/errors.ts";
import { classifyFileRole } from "../syntax/roles.ts";
import { within, contents } from "../syntax/source.ts";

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
    const source = yield* contents({ view, path, gaps });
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
  for (const file of view.glob("**/*.{ts,tsx,mts,cts}")) {
    if (!within({ root, file }) || classifyFileRole(posix.relative(root, file)) !== "production")
      continue;
    const owner = ancestors(posix.dirname(file)).find((dir) =>
      view.file(posix.join(dir, "package.json")),
    );
    if (owner === root) return true;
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
  const source = yield* contents({ view, path: manifest, gaps });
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
  if ("explicit" in data)
    for (const entry of data.explicit)
      if (!view.file(resolve(entry))) gaps.push(manifest + ": missing Cargo target " + entry);
  const node: PackageNode = {
    id: name ?? root,
    ecosystem: ecosystemOf(manifest),
    digest: fingerprint(source),
    ...details({ data, resolve }),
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
    const missing = issue({ at, kind: "ownership", detail: "missing workspace member " + member });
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
    if (!within({ root, file: path })) continue;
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
      issues.push(issue({ at: { path, line: 1, column: 1 }, kind: "ownership", detail }));
    }
  }
  const result = { value, ...grouped(issues) };
  return warnings.length ? { ...result, warnings } : result;
});

type Manifest = Effect.Success<ReturnType<typeof describe>>;
function details({ data, resolve }: { data: Manifest; resolve: (entry: string) => string }) {
  const cargo =
    "library" in data && data.library && data.crateName
      ? {
          library: resolve(data.library),
          crateName: data.crateName,
          testTargets: data.tests.map(resolve),
        }
      : {};
  return {
    manifestDependencies: unique(
      "manifestDependencies" in data ? data.manifestDependencies : data.runtimeDependencies,
    ),
    virtual: "virtual" in data && data.virtual,
    ...("exports" in data ? { exports: data.exports } : {}),
    ...cargo,
    peerDependencies: "peerDependencies" in data ? data.peerDependencies : [],
    optionalDependencies: "optionalDependencies" in data ? data.optionalDependencies : [],
    buildDependencies: "buildDependencies" in data ? data.buildDependencies : [],
  };
}

function ecosystemOf(path: string): PackageKey["ecosystem"] {
  if (/(?:\.rs|(?:^|\/)Cargo\.toml)$/u.test(path)) return "cargo";
  if (/(?:\.pyi?|(?:^|\/)pyproject\.toml)$/u.test(path)) return "python";
  return "node";
}

type PackageContext = readonly PackageNode[];
export function packageOwner(ctx: PackageContext, path: string) {
  const ecosystem = ecosystemOf(path);
  let owner: PackageNode | null = null;
  for (const pkg of ctx) {
    if (pkg.manifest === path) return pkg;
    if (pkg.ecosystem !== ecosystem || !within({ root: pkg.root, file: path })) continue;
    if (!owner || owner.root === "." || pkg.root.length > owner.root.length) owner = pkg;
  }
  return owner;
}

export function packageMatches(ctx: PackageContext, name: string) {
  const exact = ctx.filter((p) => p.id === name);
  const roots = exact.length ? exact : ctx.filter((p) => p.root === name);
  return roots.length ? roots : ctx.filter((p) => p.id.endsWith("/" + name));
}
