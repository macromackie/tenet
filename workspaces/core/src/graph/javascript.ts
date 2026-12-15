import { posix } from "node:path";
import { Effect } from "effect";
import { CompilerOptions, Exports, targets, type Target } from "./metadata.ts";
import { ancestors, config } from "./packages.ts";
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

function substitute(pattern: string, name: string) {
  const star = pattern.indexOf("*");
  if (star === -1) return pattern === name ? "" : null;
  const suffix = pattern.slice(star + 1);
  if (!name.startsWith(pattern.slice(0, star)) || !name.endsWith(suffix)) return null;
  if (name.length < pattern.length - 1) return null;
  return name.slice(star, name.length - suffix.length);
}

function mapping(paths: Record<string, Target>, name: string) {
  const keys = Object.keys(paths).sort(
    (a, b) => b.replace(/\*.*/u, "").length - a.replace(/\*.*/u, "").length,
  );
  if (Object.hasOwn(paths, name)) return targets(paths[name]);
  for (const pattern of keys) {
    const part = substitute(pattern, name);
    if (part !== null) return targets(paths[pattern]).map((path) => path.replace("*", () => part));
  }
  return null;
}

function aliasPaths(data: typeof CompilerOptions.Type, dir: string, name: string) {
  const options = data.compilerOptions ?? {};
  const base = options.baseUrl === undefined ? dir : posix.join(dir, options.baseUrl);
  const paths = options.paths ?? {};
  const match = mapping(paths, name);
  if (match) return { paths: match.map((p) => posix.join(base, p)), matched: true };
  return { paths: options.baseUrl ? [posix.join(base, name)] : [], matched: false };
}

const aliases = Effect.fnUntraced(function* (ctx: Resolver, name: string) {
  for (const dir of ancestors(posix.dirname(ctx.file.path))) {
    const path = posix.join(dir, "tsconfig.json");
    if (!(yield* ctx.read.get(ctx.view.exists, path))) continue;
    const data = yield* config(ctx.view, ctx.read, path, ctx.gaps, CompilerOptions);
    if (!data) break;
    if (data.extends) ctx.gaps.push(path + ": unsupported tsconfig extends");
    return aliasPaths(data, dir, name);
  }
  return { paths: [], matched: false };
});

function isMapping(value: Target | undefined): value is Record<string, Target> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

const entryPoints = Effect.fnUntraced(function* (ctx: Resolver, pkg: PackageNode, name: string) {
  const subpath = name.slice(pkg.id.length + 1);
  const data = yield* config(ctx.view, ctx.read, pkg.manifest, ctx.gaps, Exports);
  const exports = data?.exports;
  if (isMapping(exports) && Object.keys(exports).some((key) => key.startsWith("."))) {
    const paths = mapping(exports, subpath ? "./" + subpath : ".") ?? [];
    return paths.map((path) => posix.join(pkg.root, path));
  }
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
