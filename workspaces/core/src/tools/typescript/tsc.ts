import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { resolveTsConfig, type ResolvedTsConfig, type PackageNode } from "../../graph/index.ts";
import { compilerProjection, type View } from "../../contracts/index.ts";
import { contents } from "../inspection.ts";
import type { Adapter } from "../diagnostics.ts";

export const tsc: Adapter = {
  argv(paths, config) {
    const inputs = config ? ["--project", config] : paths;
    return ["tsc", "--noEmit", "--pretty", "false", ...inputs];
  },
  parse({ out, report }) {
    report.lines(out.stdout + "\n" + out.stderr, (line) => {
      if (/^\s/u.test(line) && report.failures.length) return;
      const match = /^(?:(.+)\((\d+),(\d+)\): )?error (TS\d+): (.+)$/u.exec(line);
      if (!match) return report.malformed();
      const [, path, row, column, code, message] = match;
      report.add({
        path: path ?? "tsconfig.json",
        line: Number(row ?? 1),
        column: Number(column ?? 1),
        code,
        message,
      });
    });
  },
};

function supported(config: ResolvedTsConfig, files: ReadonlySet<string>) {
  if (config.gaps.length || config.unresolvedExtends.length) return false;
  if (config.inputs?.some((p) => !files.has(p))) return false;
  return !["paths", "baseUrl", "rootDirs", "typeRoots", "plugins", "moduleSuffixes"].some(
    (key) => config.compilerOptions[key] !== undefined,
  );
}

function exactDeclaration(path: string, files: ReadonlySet<string>) {
  return /\.d\.[cm]?ts$/u.test(path) && !/[*?{}[\]]/u.test(path) && files.has(path);
}

function declarations(config: ResolvedTsConfig, cwd: string, files: ReadonlySet<string>) {
  const explicit = new Set<string>();
  const fields: ("files" | "include")[] = ["files", "include"];
  for (const field of fields) {
    const base = posix.dirname(config.sources[field] ?? posix.join(cwd, "tsconfig.json"));
    for (const path of config[field] ?? []) {
      if (posix.isAbsolute(path) || /[\\$]/u.test(path)) return;
      const file = posix.join(base, path);
      if (file.startsWith(cwd + "/")) continue;
      if (!exactDeclaration(file, files)) return;
      explicit.add(file);
    }
  }
  return explicit;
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

export type External = { from: string; name: string };
type Closure = {
  selected: Set<string>;
  available: ReadonlySet<string>;
  explicit: ReadonlySet<string>;
  external: External[];
};

function localInput({ closure, path }: { closure: Closure; path: string }) {
  const { available, selected } = closure;
  if (available.has(path)) {
    selected.add(path);
    return true;
  }
  // Markdown assets are outside the compiler manifest. Preserve any sidecar types.
  if (!path.endsWith(".md")) return false;
  const candidates = [path.slice(0, -3) + ".d.md.ts"];
  for (const suffix of [".d.ts", ".ts", ".tsx", ".js", ".jsx"]) candidates.push(path + suffix);
  for (const file of candidates) if (available.has(file)) selected.add(file);
  return true;
}

function follow(closure: Closure, record: Effect.Success<ReturnType<typeof inspect>>) {
  const { external, explicit } = closure;
  if (!record || (record.global && !explicit.has(record.path))) return false;
  for (const edge of record.edges) {
    if (/^(?:node|bun):/u.test(edge.specifier)) continue;
    if (edge.to) {
      if (!localInput({ closure, path: edge.to })) return false;
      continue;
    }
    const name = edge.external && packageName(edge.specifier);
    if (!name) return false;
    external.push({ from: record.path, name });
  }
  return true;
}

function initial(files: readonly string[], roots: Set<string>, explicit: Set<string>) {
  if (roots.has(".")) return new Set(files);
  const prefixes = [...roots].map((root) => root + "/");
  return new Set(
    files.filter(
      (path) =>
        !source.test(path) ||
        explicit.has(path) ||
        prefixes.some((prefix) => path.startsWith(prefix)),
    ),
  );
}

const narrow = Effect.fnUntraced(function* (ctx: View, cwd: string, files: readonly string[]) {
  const { snapshot, graph } = ctx;
  const config = yield* resolveTsConfig(snapshot, posix.join(cwd, "tsconfig.json"));
  const available = new Set(files);
  if (!supported(config, available)) return;
  const explicit = declarations(config, cwd, available);
  if (!explicit) return;
  const packages = yield* graph.packages(".");
  if (packages.gaps.length) return;
  const selected = initial(files, dependencyRoots(packages.value, cwd), explicit);
  const closure: Closure = { selected, available, explicit, external: [] };
  for (const path of selected) {
    if (!source.test(path) && !config.inputs?.includes(path)) continue;
    if (!follow(closure, yield* dependencies(ctx, path))) return;
  }
  return projectionOf(ctx, files, closure);
});

function projectionOf({ snapshot }: View, files: readonly string[], closure: Closure) {
  const { selected } = closure;
  if (selected.size === files.length) return;
  if (selected.values().some((path) => snapshot.projectedFile(path)?.mode === "symlink")) return;
  return {
    files: Object.freeze(files.filter((path) => selected.has(path))),
    external: closure.external,
  };
}

export const projectFiles = Effect.fnUntraced(function* (
  ctx: View,
  cwd: string,
  files: readonly string[],
) {
  if (cwd === ".") return { files };
  const projection = yield* narrow(ctx, cwd, files);
  if (!projection) return { files };
  if (projection.external.length) return { files, projection };
  return { files: projection.files };
});

// The sandbox verifies the package root and mounts the entire frozen installation.
// tsc resolves the original subpath against that package's exports.
export function packageName(specifier: string) {
  return /^((?:@[\w-][\w.-]*\/)?[\w-][\w.-]*)(?:\/[\w-][\w.-]*)*$/u.exec(specifier)?.[1];
}

function hasDirective(text: string) {
  const trivia = /\s+|\/\/.*|\/\*[\s\S]*?\*\/|^#!.*/guy;
  for (const [token] of text.matchAll(trivia)) {
    if (/^\/\/\/\s*<reference\s+[^>]*\/>/iu.test(token)) return true;
  }
  return false;
}

const projectReferences = Schema.Struct({ references: Schema.optionalKey(Schema.Unknown) });
const hasReferences = Effect.fnUntraced(
  function* (text: string) {
    const raw = yield* Effect.try((): unknown => Bun.JSONC.parse(text));
    const config = yield* Schema.decodeUnknownEffect(projectReferences)(raw);
    return Object.hasOwn(config, "references");
  },
  Effect.catch(() => Effect.succeed(true)),
);

const inspect = Effect.fnUntraced(function* ({ snapshot, graph }: View, path: string) {
  const entry = compilerProjection(snapshot).file(path);
  if (entry?.mode === "symlink") return;
  const text = yield* contents(snapshot, entry);
  if (text === null) return;
  if (!source.test(path)) {
    if (yield* hasReferences(text)) return;
    return { path, edges: [], global: false };
  }
  if (hasDirective(text)) return;
  const imports = yield* graph.imports(path);
  const global = "Global script scope in " + path + " may participate without explicit imports";
  if (imports.gaps.some((gap) => gap !== global)) return;
  return { path, edges: imports.value, global: imports.gaps.length > 0 };
});
const indexes = new WeakMap<View["graph"], Map<string, ReturnType<typeof inspect>>>();
const dependencies = Effect.fnUntraced(function* (ctx: View, path: string) {
  const cache = indexes.getOrInsertComputed(ctx.graph, () => new Map());
  const read = cache.get(path) ?? (yield* Effect.cached(inspect(ctx, path)));
  return yield* cache.getOrInsert(path, read);
});
