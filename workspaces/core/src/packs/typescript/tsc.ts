import { posix } from "node:path";
import { Effect } from "effect";
import { resolveTsConfig, type ResolvedTsConfig, type PackageNode } from "../../graph/index.ts";
import { compilerProjection, type Analysis } from "../../contracts/index.ts";
import { contents } from "../inspection.ts";
import type { Adapter } from "../diagnostics.ts";

export const tsc: Adapter = {
  argv(paths, config) {
    const inputs = config ? ["--project", config] : paths;
    return ["tsc", "--noEmit", "--pretty", "false", ...inputs];
  },
  parse: function parseTsc7(out, report) {
    report.lines(out.stdout + "\n" + out.stderr, (line) => {
      if (/^\s/u.test(line) && report.failures.length) return;
      const match = /^(?:(.+)\((\d+),(\d+)\): )?error (TS\d+): (.+)$/u.exec(line);
      if (!match) return report.malformed();
      const [, path, row, column, code, message] = match;
      report.add(path ?? "tsconfig.json", Number(row ?? 1), Number(column ?? 1), code, message);
    });
  },
};

function confined(config: ResolvedTsConfig, cwd: string) {
  if (config.gaps.length || config.unresolvedExtends.length) return false;
  const options = config.compilerOptions;
  if (["paths", "baseUrl", "rootDirs", "typeRoots", "plugins"].some((key) => options[key]))
    return false;
  for (const field of ["files", "include"] as const) {
    const base = posix.dirname(config.sources[field] ?? posix.join(cwd, "tsconfig.json"));
    for (const path of config[field] ?? []) {
      if (!posix.join(base, path).startsWith(cwd + "/")) return false;
    }
  }
  return true;
}

function dependencyRoots(packages: readonly PackageNode[], cwd: string) {
  const roots = new Set([cwd]);
  for (const root of roots) {
    const pkg = packages.find((candidate) => candidate.root === root);
    if (!pkg) continue;
    for (const dep of packages) if (pkg.dependencies.includes(dep.id)) roots.add(dep.root);
  }
  return roots;
}

const source = /\.(?:[cm]?[jt]s|[jt]sx)$/u;

export const projectFiles = Effect.fnUntraced(function* (
  ctx: Analysis,
  cwd: string,
  files: readonly string[],
) {
  if (cwd === ".") return files;
  const { snapshot, read, graph } = ctx;
  const config = yield* resolveTsConfig(snapshot, read, posix.join(cwd, "tsconfig.json"));
  if (!confined(config, cwd)) return files;
  const packages = yield* read.get(graph.packages, ".");
  if (packages.gaps.length) return files;
  const roots = dependencyRoots(packages.value, cwd);
  const selected = new Set(
    files.filter(
      (path) =>
        !source.test(path) ||
        [...roots].some((root) => root === "." || path.startsWith(root + "/")),
    ),
  );
  const available = new Set(files);
  for (const path of selected) {
    if (!source.test(path) && !/tsconfig.*\.json$/u.test(path)) continue;
    const imports = yield* dependencies(ctx, path);
    if (!imports) return files;
    for (const target of imports) {
      if (!available.has(target)) return files;
      selected.add(target);
    }
  }
  return files.filter((path) => selected.has(path));
});

const dependencies = Effect.fnUntraced(function* (
  { read, snapshot, graph }: Analysis,
  path: string,
) {
  const entry = yield* read.get(compilerProjection(snapshot).file, path);
  if (entry?.mode === "symlink") return;
  const text = yield* contents(snapshot, entry);
  if (text === null || /<reference\s|\breferences\b/u.test(text)) return;
  if (!source.test(path)) return [];
  const imports = yield* read.get(graph.imports, path);
  if (imports.gaps.length) return;
  const targets: string[] = [];
  for (const edge of imports.value) {
    if (edge.specifier.startsWith("node:")) continue;
    if (!edge.to) return;
    targets.push(edge.to);
  }
  return targets;
});
