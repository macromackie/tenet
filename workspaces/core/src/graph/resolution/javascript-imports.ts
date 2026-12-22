import { posix } from "node:path";
import { Effect } from "effect";
import { mapping } from "./node-manifest.ts";
import { nearestConfig, type ResolvedTsConfig } from "./tsconfig.ts";
import { issue } from "../syntax/errors.ts";
import type { ImportEdge, PackageNode } from "../syntax/file-schema.ts";
import type { Resolver } from "./resolver-context.ts";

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
  const data = yield* nearestConfig(ctx.view, ctx.file.path, ctx.gaps);
  if (data) return aliasPaths(data, name);
  return { paths: [], matched: false };
});

function entryPoints(pkg: PackageNode, name: string) {
  const subpath = name.slice(pkg.id.length + 1);
  if (pkg.exports) {
    const selected = mapping(pkg.exports, subpath ? "./" + subpath : ".") ?? [];
    return selected.map((path) => posix.join(pkg.root, path));
  }
  if (subpath) return [posix.join(pkg.root, subpath)];
  return [...pkg.entries, posix.join(pkg.root, "index"), posix.join(pkg.root, "src/index")];
}

export function publicEntry(pkg: PackageNode, edge: ImportEdge) {
  if (pkg.ecosystem !== "node" || !edge.to) return true;
  if (pkg.exports && edge.specifier !== pkg.id && !edge.specifier.startsWith(pkg.id + "/"))
    return false;
  const name = pkg.exports ? edge.specifier : pkg.id;
  return entryPoints(pkg, name).flatMap(candidates).includes(edge.to);
}

export const javascript = Effect.fnUntraced(function* (ctx: Resolver, edge: ImportEdge) {
  const name = edge.specifier;
  if (/^(?:node:|bun:)/u.test(name)) return { to: null, external: true };
  if (/^\.{1,2}(?:\/|$)/u.test(name)) {
    const path = posix.join(posix.dirname(ctx.file.path), name);
    return { to: ctx.find(candidates(path)), external: false };
  }
  const alias = yield* aliases(ctx, name);
  const to = ctx.find(alias.paths.flatMap(candidates));
  if (to || alias.matched) return { to, external: false };
  const packages = yield* ctx.workspace();
  const matches = packages.filter(
    (pkg) =>
      pkg.manifest.endsWith("package.json") && (name === pkg.id || name.startsWith(pkg.id + "/")),
  );
  if (matches.length > 1) {
    return {
      to: null,
      external: false,
      issue: issue({ at: edge, kind: "ownership", detail: "Ambiguous workspace package " + name }),
    };
  }
  const pkg = matches[0];
  if (!pkg) return { to: null, external: !name.startsWith("/") && !name.startsWith("#") };
  const paths = entryPoints(pkg, name);
  return { to: ctx.find(paths.flatMap(candidates)), external: false };
});
