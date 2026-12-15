import { posix } from "node:path";
import { Effect } from "effect";
import { Exports, exportPaths, mapping } from "./metadata.ts";
import { nearestConfig, type ResolvedTsConfig } from "./tsconfig.ts";
import { config } from "./packages.ts";
import type { PackageNode } from "./index.ts";
import type { Resolver } from "./resolve.ts";

const replacements = new Map([
  [".js", [".ts", ".tsx", ".d.ts", ".js", ".jsx"]],
  [".jsx", [".tsx", ".jsx"]],
  [".mjs", [".mts", ".d.mts", ".mjs"]],
  [".cjs", [".cts", ".d.cts", ".cjs"]],
]);
const extensions = [".ts", ".tsx", ".mts", ".cts", ".d.ts", ".js", ".jsx", ".mjs", ".cjs"];

function candidates(path: string) {
  const ext = posix.extname(path);
  const replace = replacements.get(ext);
  if (replace) return replace.map((suffix) => path.slice(0, -ext.length) + suffix);
  if (ext === ".json" || extensions.includes(ext)) return [path];
  return [
    path,
    ...extensions.map((e) => path + e),
    ...extensions.map((e) => posix.join(path, "index" + e)),
  ];
}

function aliasPaths(data: ResolvedTsConfig, name: string) {
  const { compilerOptions: options, sources } = data;
  const dir = posix.dirname(sources.baseUrl ?? sources.paths ?? "tsconfig.json");
  const base = options.baseUrl === undefined ? dir : posix.join(dir, options.baseUrl);
  const paths = options.paths ?? {};
  const match = mapping(paths, name);
  if (match) return { paths: match.map((p) => posix.join(base, p)), matched: true };
  return { paths: options.baseUrl !== undefined ? [posix.join(base, name)] : [], matched: false };
}

const aliases = Effect.fnUntraced(function* (ctx: Resolver, name: string) {
  const data = yield* nearestConfig(ctx.view, ctx.read, ctx.file.path, ctx.gaps);
  if (data) return aliasPaths(data, name);
  return { paths: [], matched: false };
});

const entryPoints = Effect.fnUntraced(function* (ctx: Resolver, pkg: PackageNode, name: string) {
  const subpath = name.slice(pkg.id.length + 1);
  const data = yield* config(ctx.view, ctx.read, pkg.manifest, ctx.gaps, Exports);
  const paths = exportPaths(data?.exports, subpath);
  if (paths) return paths.map((path) => posix.join(pkg.root, path));
  if (subpath) return [posix.join(pkg.root, subpath)];
  return [...pkg.entries, posix.join(pkg.root, "index"), posix.join(pkg.root, "src/index")];
});

export const javascript = Effect.fnUntraced(function* (ctx: Resolver, name: string) {
  if (/^(?:node:|bun:)/u.test(name)) return { to: null, external: true };
  if (/^\.{1,2}(?:\/|$)/u.test(name)) {
    const path = posix.join(posix.dirname(ctx.file.path), name);
    return { to: yield* ctx.find(candidates(path)), external: false };
  }
  const alias = yield* aliases(ctx, name);
  const to = yield* ctx.find(alias.paths.flatMap(candidates));
  if (to || alias.matched) return { to, external: false };
  const packages = yield* ctx.workspace();
  const matches = packages.filter(
    (pkg) =>
      pkg.manifest.endsWith("package.json") && (name === pkg.id || name.startsWith(pkg.id + "/")),
  );
  if (matches.length > 1) ctx.gaps.push("ambiguous workspace package " + name);
  const pkg = matches[0];
  if (!pkg) return { to: null, external: !name.startsWith("/") && !name.startsWith("#") };
  const paths = yield* entryPoints(ctx, pkg, name);
  return { to: yield* ctx.find(paths.flatMap(candidates)), external: false };
});
