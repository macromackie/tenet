import { posix } from "node:path";
import type { Tool } from "./index.ts";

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

export function executionTargets(tool: Tool, paths: readonly string[]) {
  const files = new Set(paths);
  const targets = new Map<string, Target>();
  for (const path of paths) {
    if (!settings[tool].source.test(path)) continue;
    const { root, config } = locate(tool, path, files);
    const target = targets.get(root) ?? { root, config, paths: [] };
    target.paths.push(path);
    targets.set(root, target);
  }
  return targets;
}
