import { Effect, Schema } from "effect";
import { resolveTsConfig, nodeMetadata } from "../graph/index.ts";
import { posix } from "node:path";

import type { Snapshot } from "../snapshot/index.ts";
import type { ConfigurationImpact } from "./bindings.ts";
import type { View, Project } from "./project.ts";
import type { Rule, Tool } from "./policy.ts";

const typescript = /\.(?:[cm]?ts|tsx)$/u;
const javascript = /\.(?:[cm]?[jt]s|[jt]sx)$/u;
const python = /\.pyi?$/u;
const rust = /\.rs$/u;

const settings = {
  oxlint: {
    source: javascript,
    configs: [".oxlintrc.json", ".oxlintrc.jsonc"],
    manifest: "package.json",
  },
  oxfmt: {
    source: javascript,
    configs: [".oxfmtrc.json", ".oxfmtrc.jsonc"],
    manifest: "package.json",
  },
  tsc: { source: typescript, configs: ["tsconfig.json"], manifest: "package.json" },
  ruff: {
    source: python,
    configs: [".ruff.toml", "ruff.toml", "pyproject.toml"],
    manifest: "pyproject.toml",
  },
  ty: { source: python, configs: ["ty.toml", "pyproject.toml"], manifest: "pyproject.toml" },
  clippy: { source: rust, configs: ["Cargo.toml"], manifest: "Cargo.toml" },
  rustfmt: {
    source: rust,
    configs: ["rustfmt.toml", ".rustfmt.toml", "Cargo.toml"],
    manifest: "Cargo.toml",
  },
  cargo: { source: rust, configs: ["Cargo.toml"], manifest: "Cargo.toml" },
};

export const source = /\.(?:[cm]?[jt]s|[jt]sx|py|rs)$/u;

export function applies(clause: string, path: string) {
  if (clause.startsWith("typescript@2#")) return typescript.test(path);
  switch (clause) {
    case "typescript@1#explicit-exports":
      return typescript.test(path);
    case "python@1#package-boundaries":
      return path.endsWith(".py");
    case "rust@1#unsafe-containment":
      return rust.test(path);
    case "universal@1#file-ceiling":
    case "universal@1#function-ceiling":
      return source.test(path);
    default:
      return true;
  }
}

type Target = { root: string; config: string | null; paths: string[] };

function defaultRoot(tool: Tool, files: ReadonlySet<string>) {
  if (tool !== "oxlint" && tool !== "oxfmt") return;
  return files.has("tsconfig.json") || files.has("package.json") ? "." : undefined;
}

function locate(tool: Tool, path: string, files: ReadonlySet<string>) {
  const { configs, manifest } = settings[tool];
  let fallback = defaultRoot(tool, files);
  let root = posix.dirname(path);
  while (true) {
    const config = configs.find((name) => files.has(posix.join(root, name)));
    if (config) return { root, config };
    if (files.has(posix.join(root, manifest))) fallback ??= root;
    if (root === ".") return { root: fallback ?? ".", config: null };
    root = posix.dirname(root);
  }
}

// Use the same projection for tsc planning and manifest reads. Other tools
// retain the ordinary snapshot so an auxiliary path cannot become a lint target.
const projections = new WeakMap<Snapshot, Snapshot>();
export function compilerProjection(snapshot: Snapshot): Snapshot {
  return projections.getOrInsertComputed(snapshot, () =>
    Object.freeze({ ...snapshot, file: snapshot.projectedFile, glob: snapshot.projectedGlob }),
  );
}

const indexes = new WeakMap<readonly string[], Map<Tool, ReadonlyMap<string, Target>>>();

export function executionTargets(tool: Tool, paths: readonly string[]) {
  if (!Object.isFrozen(paths)) return indexTargets(tool, paths);
  const cache = indexes.getOrInsertComputed(paths, () => new Map());
  const targets = cache.getOrInsertComputed(tool, () => {
    const index = indexTargets(tool, paths);
    for (const target of index.values()) {
      Object.freeze(target.paths);
      Object.freeze(target);
    }
    return index;
  });
  return new Map(targets);
}

function indexTargets(tool: Tool, paths: readonly string[]) {
  const files = new Set(paths);
  const targets = new Map<string, Target>();
  const directories = new Map<string, ReturnType<typeof locate>>();
  for (const path of paths) {
    if (!settings[tool].source.test(path)) continue;
    const { root, config } = directories.getOrInsertComputed(posix.dirname(path), () =>
      locate(tool, path, files),
    );
    const target = targets.get(root) ?? { root, config, paths: [] };
    target.paths.push(path);
    targets.set(root, target);
  }
  return targets;
}

export function included(
  scope: ReadonlySet<string> | undefined,
  files: readonly string[],
  config: string | null,
  extra: readonly string[],
) {
  return (
    !scope ||
    files.some((p) => scope.has(p)) ||
    (config && scope.has(config)) ||
    extra.some((p) => scope.has(p))
  );
}
export function packageId(native: boolean, root: string, view: View, config: string | null) {
  if (native) return root;
  const manifest = posix.join(root, "package.json");
  return view.snapshot.file(manifest) ? manifest : (config ?? root);
}

export function projectedTargets(view: View, tool: Rule["tool"], scope?: ReadonlySet<string>) {
  return tool === "tsc" && scope
    ? executionTargets(tool, view.snapshot.projectedGlob("**/*"))
    : null;
}

export function pathVectors() {
  const buckets = new Map<string, (readonly string[])[]>();
  return (paths: readonly string[]) => {
    const key = JSON.stringify([paths.length, paths[0], paths.at(-1)]);
    const bucket = buckets.getOrInsertComputed(key, () => []);
    const existing = bucket.find(
      (other) => other === paths || paths.every((p, i) => p === other[i]),
    );
    if (existing) return existing;
    const vector = Object.isFrozen(paths) ? paths : Object.freeze([...paths]);
    bucket.push(vector);
    return vector;
  };
}

export const compilerDependencies = Effect.fnUntraced(function* (
  view: View,
  tool: Tool,
  file: string | null,
) {
  if (tool !== "tsc" || !file) return [];
  const config = yield* resolveTsConfig(view.snapshot, file);
  const paths = [...(config.inputs ?? [])];
  for (const key of ["files", "include"] as const) {
    const base = posix.dirname(config.sources[key] ?? file);
    for (const entry of config[key] ?? []) {
      const path = posix.join(base, entry);
      if (/\.d\.[cm]?ts$/u.test(path) && view.snapshot.projectedFile(path)) paths.push(path);
    }
  }
  return paths;
});

type Kind = ConfigurationImpact["kind"];
export type Delta = { kind: Kind; reason: string; names?: Set<string> };
const record = Schema.is(Schema.Record(Schema.String, Schema.Json));

const nodeData = Effect.fnUntraced(function* ({ view, path }: { view: View; path: string }) {
  if (!view.snapshot.file(path)) return;
  return (yield* nodeMetadata({ path, graph: view.graph }))?.data;
});
type Table = NonNullable<Effect.Success<ReturnType<typeof nodeData>>>;
function changed({ before, after }: { before: Table; after: Table }) {
  return [...new Set([...Object.keys(before), ...Object.keys(after)])].filter(
    (key) => JSON.stringify(before[key]) !== JSON.stringify(after[key]),
  );
}

function dependencyDelta({
  before = {},
  after = {},
  key,
}: {
  before: Table[string] | undefined;
  after: Table[string] | undefined;
  key: string;
}): Delta {
  if (!record(before) || !record(after)) return { kind: "unresolved", reason: "Invalid " + key };
  const names = new Set(changed({ before, after }));
  return { kind: "dependency", reason: key + ": " + [...names].join(", "), names };
}
function manifestDelta({ before, after }: { before: Table; after: Table }) {
  const result: Delta[] = [];
  for (const key of changed({ before, after })) {
    const old = before[key],
      next = after[key];
    if (key === "version" && typeof old === "string" && typeof next === "string")
      result.push({ kind: "version", reason: "Package version changed" });
    else if (/^(name|private|type|workspaces)$/u.test(key))
      result.push({ kind: "identity", reason: key });
    else if (/^(exports|main|module|types|bin|imports|typesVersions)$/u.test(key))
      result.push({ kind: "entry-point", reason: key });
    else if (/^(?:devD|peerD|optionalD|d)ependencies$/u.test(key))
      result.push(dependencyDelta({ before: old, after: next, key }));
    else if (key === "scripts") result.push({ kind: "verification", reason: key });
    else result.push({ kind: "unresolved", reason: "Unclassified manifest field " + key });
  }
  return result;
}

function lockDelta({ before, after }: { before: Table; after: Table }): Delta[] {
  const result: Delta[] = [];
  for (const key of changed({ before, after })) {
    const old = before[key],
      next = after[key];
    if (!record(old) || !record(next)) return [];
    const names = changed({ before: old, after: next });
    if (key === "workspaces") {
      for (const name of names) {
        const a = old[name],
          b = next[name];
        if (!record(a) || !record(b)) return [];
        result.push(...manifestDelta({ before: a, after: b }));
      }
    } else if (key === "packages") {
      const affected = new Set(names.map(dependencyName));
      for (const packages of [old, next]) expandDependencies({ packages, affected });
      result.push({ kind: "dependency", reason: "Resolved " + names.join(", "), names: affected });
    } else return [];
  }
  return result;
}

function dependencyName(key: string) {
  return /(?:^|\/)(@[^/]+\/[^/]+|[^/]+)$/u.exec(key)?.[1] ?? key;
}
function expandDependencies({ packages, affected }: { packages: Table; affected: Set<string> }) {
  const parents = new Map<string, string[]>();
  for (const [name, entry] of Object.entries(packages)) {
    const data: unknown = Array.isArray(entry) ? entry[2] : undefined;
    if (!record(data)) continue;
    for (const [, table] of Object.entries(data).filter(([kind]) => /dependencies$/iu.test(kind))) {
      if (!record(table)) continue;
      for (const dep of Object.keys(table)) parents.getOrInsert(dep, []).push(dependencyName(name));
    }
  }
  for (const dep of affected) for (const parent of parents.get(dep) ?? []) affected.add(parent);
}

export const nodeChanges = Effect.fnUntraced(function* ({
  project,
  path,
}: {
  project: Project;
  path: string;
}) {
  const before = yield* nodeData({ view: project.base, path });
  const after = yield* nodeData({ view: project.head, path });
  if (before && after) {
    const changes = path.endsWith("bun.lock")
      ? lockDelta({ before, after })
      : manifestDelta({ before, after });
    if (changes.length) return changes;
    if (!changed({ before, after }).length) return [];
  }
  return [
    { kind: "unresolved", reason: "Added, removed or unrecognized package inputs" } satisfies Delta,
  ];
});
