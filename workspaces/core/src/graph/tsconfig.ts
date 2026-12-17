import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { Text } from "./decode.ts";
import { graphError, type ReadError } from "./errors.ts";
import { contents } from "./source.ts";
import { metadata, Exports, exportPaths, targets } from "./metadata.ts";
import { ancestors, config, repoPath } from "./packages.ts";

const List = Schema.Array(Text);
const Options = Schema.StructWithRest(
  Schema.Struct({
    strict: Schema.optionalKey(Schema.Boolean),
    noUncheckedIndexedAccess: Schema.optionalKey(Schema.Boolean),
    exactOptionalPropertyTypes: Schema.optionalKey(Schema.Boolean),
    moduleDetection: Schema.optionalKey(Text),
    baseUrl: Schema.optionalKey(Schema.String),
    paths: Schema.optionalKey(Schema.Record(Text, List)),
    types: Schema.optionalKey(List),
  }),
  [Schema.Record(Text, Schema.Json)],
);
const Config = Schema.Struct({
  extends: Schema.optionalKey(Schema.Union([Text, List])),
  compilerOptions: Schema.optionalKey(Options),
  include: Schema.optionalKey(List),
  exclude: Schema.optionalKey(List),
  files: Schema.optionalKey(List),
});
const Package = Schema.Struct({
  ...Exports.fields,
  name: Schema.optionalKey(Text),
  tsconfig: Schema.optionalKey(Text),
});

export type ResolvedTsConfig = {
  readonly compilerOptions: typeof Options.Type;
  readonly include?: readonly string[];
  readonly exclude?: readonly string[];
  readonly files?: readonly string[];
  readonly inputs?: readonly string[];
  readonly sources: Readonly<Record<string, string>>;
  readonly unresolvedExtends: readonly string[];
  readonly gaps: readonly string[];
};

function merge(base: ResolvedTsConfig, child: ResolvedTsConfig): ResolvedTsConfig {
  return {
    ...base,
    ...child,
    compilerOptions: { ...base.compilerOptions, ...child.compilerOptions },
    inputs: [...new Set([...(base.inputs ?? []), ...(child.inputs ?? [])])],
    sources: { ...base.sources, ...child.sources },
    unresolvedExtends: [...new Set([...base.unresolvedExtends, ...child.unresolvedExtends])],
    gaps: [...new Set([...base.gaps, ...child.gaps])],
  };
}

function options(path: string, data: typeof Config.Type, gaps: string[]): ResolvedTsConfig {
  const compilerOptions = data.compilerOptions ?? {};
  const inherited: {
    include?: readonly string[];
    files?: readonly string[];
    exclude?: readonly string[];
  } = {};
  const keysToInherit: (keyof typeof inherited)[] = ["include", "exclude", "files"];
  for (const key of keysToInherit) {
    if (data[key]) inherited[key] = data[key];
  }
  const keys = [...Object.keys(compilerOptions), ...Object.keys(inherited)];
  return {
    ...inherited,
    compilerOptions,
    inputs: [path],
    sources: Object.fromEntries(keys.map((key) => [key, path])),
    gaps,
    unresolvedExtends: [],
  };
}

function empty(gaps: string[] = [], unresolvedExtends: string[] = []): ResolvedTsConfig {
  return { compilerOptions: {}, sources: {}, unresolvedExtends, gaps };
}

function packageEntries(info: typeof Package.Type | null, subpath: string) {
  const paths = exportPaths(info?.exports, subpath);
  const exports = paths ?? (subpath ? [] : targets(info?.exports));
  const entries = exports.filter((entry) => entry.endsWith(".json"));
  if (!subpath && info?.tsconfig) entries.unshift(info.tsconfig);
  entries.push(subpath || "tsconfig.json");
  return entries;
}

class Configs {
  private readonly memo = new Map<string, ResolvedTsConfig>();

  constructor(private view: Snapshot) {}

  private find(base: string) {
    if (!repoPath(base)) return;
    const paths = [base, base + ".json", posix.join(base, "tsconfig.json")];
    for (const file of paths) {
      if (file !== "." && this.view.file(file)) return file;
    }
    return undefined;
  }

  private entry(pkg: string, subpath: string, info: typeof Package.Type | null) {
    for (const entry of packageEntries(info, subpath)) {
      const found = this.find(posix.join(pkg, entry));
      if (found) return found;
    }
    return undefined;
  }

  private installed(pkg: string, subpath: string) {
    return Effect.gen({ self: this }, function* () {
      const manifest = posix.join(pkg, "package.json");
      if (!this.view.file(manifest)) return this.find(posix.join(pkg, subpath));
      const info = yield* config(this.view, manifest, [], Package);
      return this.entry(pkg, subpath, info);
    });
  }

  private packageConfig(dir: string, specifier: string) {
    return Effect.gen({ self: this }, function* () {
      const parts = specifier.split("/");
      const id = parts.splice(0, specifier.startsWith("@") ? 2 : 1).join("/");
      const subpath = parts.join("/");
      for (const root of ancestors(dir)) {
        const pkg = posix.join(root, "node_modules", id);
        const found = yield* this.installed(pkg, subpath);
        if (found) return found;
      }
      for (const manifest of this.view.glob("**/package.json")) {
        const info = yield* config(this.view, manifest, [], Package);
        if (info?.name !== id) continue;
        const found = this.entry(posix.dirname(manifest), subpath, info);
        if (found) return found;
      }
      return undefined;
    });
  }

  private parent(
    path: string,
    specifier: string,
    stack: Set<string>,
  ): Effect.Effect<ResolvedTsConfig, ReadError> {
    return Effect.gen({ self: this }, function* () {
      const dir = posix.dirname(path);
      const local = /^\.{1,2}(?:\/|$)/u.test(specifier);
      if (!local && !repoPath(specifier)) return empty([path + ": invalid extends " + specifier]);
      const target = local
        ? this.find(posix.join(dir, specifier))
        : yield* this.packageConfig(dir, specifier);
      if (target) return yield* this.resolve(target, stack);
      return empty([path + ": unresolved extends " + specifier], local ? [] : [specifier]);
    });
  }

  resolve(path: string, stack = new Set<string>()): Effect.Effect<ResolvedTsConfig, ReadError> {
    return Effect.gen({ self: this }, function* () {
      const known = this.memo.get(path);
      if (known) return known;
      if (stack.has(path)) return empty([path + ": cyclic tsconfig inheritance"]);
      const gaps: string[] = [];
      const text = yield* contents({ view: this.view, path, gaps });
      if (text === null) return empty(gaps);
      const data = yield* metadata(path, text, Config, true).pipe(
        Effect.catch(() => Effect.succeed(null)),
      );
      if (!data) return empty([path + ": invalid configuration"]);
      stack.add(path);
      const parents = typeof data.extends === "string" ? [data.extends] : (data.extends ?? []);
      let inherited = empty();
      for (const item of parents)
        inherited = merge(inherited, yield* this.parent(path, item, stack));
      stack.delete(path);
      const result = merge(inherited, options(path, data, gaps));
      if (!result.gaps.length || !stack.size) this.memo.set(path, result);
      return result;
    });
  }
}

const views = new WeakMap<Snapshot, Configs>();
export const resolveTsConfig = Effect.fn("tenet.graph.resolveTsConfig")(function* (
  view: Snapshot,
  path: string,
) {
  const configs = views.getOrInsertComputed(view, () => new Configs(view));
  return yield* configs.resolve(posix.normalize(path)).pipe(Effect.mapError(graphError));
});

export const nearestConfig = Effect.fnUntraced(function* (
  view: Snapshot,
  file: string,
  gaps: string[],
) {
  for (const dir of ancestors(posix.dirname(file))) {
    const path = posix.join(dir, "tsconfig.json");
    if (!view.file(path)) continue;
    const data = yield* resolveTsConfig(view, path);
    gaps.push(...data.gaps);
    return data;
  }
  return undefined;
});

function listed(
  path: string,
  config: ResolvedTsConfig,
  key: "include" | "exclude" | "files",
  project: string,
) {
  const dir = posix.dirname(config.sources[key] ?? project);
  const values = config[key];
  if (!values) return key === "include" && !config.files && withinProject(path, dir);
  return values.some((pattern) => {
    const target = posix.join(dir, pattern);
    if (key === "files") return path === target;
    return withinProject(path, target) || new Bun.Glob(target).match(path);
  });
}

function withinProject(path: string, dir: string) {
  return dir === "." || path === dir || path.startsWith(dir.replace(/\/$/u, "") + "/");
}

export function compilerIncludes(path: string, project: string, config: ResolvedTsConfig) {
  if (listed(path, config, "files", project)) return true;
  if (!listed(path, config, "include", project)) return false;
  if (config.exclude) return !listed(path, config, "exclude", project);
  const out = config.compilerOptions.outDir;
  if (typeof out !== "string") return true;
  const owner = config.sources.outDir ?? project;
  return !withinProject(path, posix.join(posix.dirname(owner), out));
}
