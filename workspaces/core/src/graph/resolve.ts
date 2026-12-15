import { posix } from "node:path";
import { Effect } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { validateImport } from "./json.ts";
import type { FileFacts, Graph, ImportEdge, PackageNode } from "./index.ts";
import { javascript } from "./javascript.ts";
import { repoPath } from "./packages.ts";

type Context = Pick<Graph, "packages" | "owner"> & { view: Snapshot; read: Reader };

export class Resolver {
  readonly view: Snapshot;
  readonly read: Reader;
  private packages?: readonly PackageNode[];
  private owner?: PackageNode | null;

  constructor(
    private ctx: Context,
    readonly file: FileFacts,
    readonly gaps: string[],
  ) {
    this.view = ctx.view;
    this.read = ctx.read;
  }

  find(paths: readonly string[]) {
    return Effect.gen({ self: this }, function* () {
      for (const path of new Set(paths)) {
        if (!repoPath(path) || path === ".") continue;
        if (!(yield* this.read.get(this.view.exists, path))) continue;
        if (yield* this.read.get(this.view.file, path)) return path;
      }
      return null;
    });
  }

  workspace() {
    return Effect.gen({ self: this }, function* () {
      if (!this.packages) {
        const result = yield* this.read.get(this.ctx.packages, ".");
        this.gaps.push(...result.gaps);
        this.packages = result.value;
      }
      return this.packages;
    });
  }

  root() {
    return Effect.gen({ self: this }, function* () {
      if (this.owner === undefined) {
        const result = yield* this.read.get(this.ctx.owner, this.file.path);
        this.gaps.push(...result.gaps);
        this.owner = result.value;
      }
      return this.owner?.root ?? ".";
    });
  }
}

function pyCandidates(base: string) {
  return [base + ".py", posix.join(base, "__init__.py")];
}

const python = Effect.fnUntraced(function* (ctx: Resolver, name: string) {
  const dir = posix.dirname(ctx.file.path);
  const dots = /^\.+/u.exec(name)?.[0].length ?? 0;
  const module = name.slice(dots).replaceAll(".", "/");
  if (dots) {
    const path = posix.join(dir, "../".repeat(dots - 1), module);
    return { to: yield* ctx.find(pyCandidates(path)), external: false };
  }
  return yield* pythonPackage(ctx, module, dir);
});

const pythonPackage = Effect.fnUntraced(function* (ctx: Resolver, module: string, dir: string) {
  const root = yield* ctx.root();
  const [first] = module.split("/");
  const roots = new Set([root, posix.join(root, "src"), ".", "src", dir]);
  let local = false;
  for (const pkg of yield* ctx.workspace()) {
    if (!pkg.manifest.endsWith("pyproject.toml") || pkg.id.replaceAll("-", "_") !== first) continue;
    roots.add(pkg.root);
    roots.add(posix.join(pkg.root, "src"));
    local = true;
  }
  for (const base of roots) {
    const to = yield* ctx.find(pyCandidates(posix.join(base, module)));
    if (to) return { to, external: false };
    if (first && (yield* ctx.read.get(ctx.view.exists, posix.join(base, first)))) local = true;
  }
  return { to: null, external: !local };
});

function moduleDir(path: string) {
  if (/(?:^|\/)(?:main|lib|mod)\.rs$/u.test(path)) return posix.dirname(path);
  return path.slice(0, -3);
}

const rustModule = Effect.fnUntraced(function* (ctx: Resolver, dir: string, parts: string[]) {
  while (parts.length) {
    const path = posix.join(dir, ...parts);
    const to = yield* ctx.find([path + ".rs", posix.join(path, "mod.rs")]);
    if (to) return to;
    parts.pop();
  }
  return null;
});

const crateRoot = Effect.fnUntraced(function* (ctx: Resolver) {
  const root = yield* ctx.root();
  const dir = posix.dirname(ctx.file.path);
  if (root !== "." || ctx.file.path.startsWith("src/")) return posix.join(root, "src");
  const src = dir.match(/^(.*\/src)(?:\/|$)/u);
  return src?.[1] ?? ".";
});

const rust = Effect.fnUntraced(function* (ctx: Resolver, edge: ImportEdge) {
  const name = edge.specifier;
  const parts = name.replace(/^::/u, "").split("::");
  const first = parts[0] ?? "";
  const mod = ctx.file.symbols.some(
    (s) => s.shape === "mod" && s.name === name && s.line === edge.line,
  );
  if (mod) return { to: yield* rustModule(ctx, moduleDir(ctx.file.path), parts), external: false };
  if (["std", "core", "alloc"].includes(first)) return { to: null, external: true };
  const dir = yield* rustDirectory(ctx, parts, first);
  const internal = ["crate", "self", "super"].includes(first);
  const to = yield* rustModule(ctx, dir, parts);
  if (to || internal) return { to, external: false };
  return yield* rustPackage(ctx, name, first);
});

const rustDirectory = Effect.fnUntraced(function* (ctx: Resolver, parts: string[], first: string) {
  let dir = yield* crateRoot(ctx);
  if (first === "self" || first === "super") dir = moduleDir(ctx.file.path);
  if (first === "crate" || first === "self") parts.shift();
  while (parts[0] === "super") {
    dir = posix.dirname(dir);
    parts.shift();
  }
  return dir;
});

const rustPackage = Effect.fnUntraced(function* (ctx: Resolver, name: string, first: string) {
  const pkg = (yield* ctx.workspace()).find(
    (p) => p.manifest.endsWith("Cargo.toml") && p.id.replaceAll("-", "_") === first,
  );
  if (!pkg) return { to: null, external: true };
  const target = yield* rustModule(ctx, posix.join(pkg.root, "src"), name.split("::").slice(1));
  return { to: target ?? (yield* ctx.find(pkg.entries)), external: false };
});

function resolve(ctx: Resolver, edge: ImportEdge) {
  switch (ctx.file.language) {
    case "python":
      return python(ctx, edge.specifier);
    case "rust":
      return rust(ctx, edge);
    case "typescript":
      return javascript(ctx, edge.specifier);
  }
}

export const resolveImports = Effect.fnUntraced(function* (
  context: Context,
  file: FileFacts,
  initial: readonly string[],
) {
  const ctx = new Resolver(context, file, [...initial]);
  const imports: ImportEdge[] = [];
  for (const edge of file.imports) {
    const { to, external } = yield* resolve(ctx, edge);
    if (!external && !to)
      ctx.gaps.push(file.path + ":" + edge.line + " unresolved import " + edge.specifier);
    const resolved = { ...edge, to, external };
    if (file.language === "typescript")
      yield* validateImport(ctx.view, ctx.read, resolved, ctx.gaps);
    imports.push(resolved);
  }
  return { value: { ...file, imports }, gaps: [...new Set(ctx.gaps)] };
});
