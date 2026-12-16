import { Effect } from "effect";
import { resolveTsConfig } from "../graph/index.ts";
import { posix } from "node:path";

import type { Snapshot } from "../snapshot/index.ts";
import type { View } from "./project.ts";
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
