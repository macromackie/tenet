import { posix } from "node:path";
import { Effect } from "effect";
import type { Reader } from "../kernel/index.ts";
import type { Snapshot } from "../snapshot/index.ts";
import { validateImport } from "./json.ts";
import { nearestConfig } from "./tsconfig.ts";
import { issue, grouped } from "./issues.ts";
import { usage } from "./role-assignment.ts";
import { rustTarget, type RustIndex } from "./rust-modules.ts";
import type {
  GraphIssue,
  RoleAssignment,
  FileFacts,
  Graph,
  ImportEdge,
  PackageNode,
} from "./index.ts";
import { javascript } from "./javascript.ts";
import { repoPath } from "./packages.ts";

type Context = Pick<Graph, "packages" | "owner"> & { view: Snapshot; read: Reader };

export class Resolver {
  readonly view: Snapshot;
  readonly read: Reader;
  readonly gaps: string[] = [];
  readonly missing = new Set<string>();
  private packages?: readonly PackageNode[];
  private owner?: PackageNode | null;

  constructor(
    private ctx: Context,
    readonly file: FileFacts,
    readonly issues: GraphIssue[],
  ) {
    this.view = ctx.view;
    this.read = ctx.read;
  }

  find(paths: readonly string[]) {
    return Effect.gen({ self: this }, function* () {
      for (const path of new Set(paths)) {
        if (!repoPath(path) || path === ".") continue;
        if (yield* this.read.get(this.view.projectedFile, path)) return path;
        this.missing.add(path);
      }
      return null;
    });
  }

  workspace() {
    return Effect.gen({ self: this }, function* () {
      if (!this.packages) {
        const result = yield* this.read.get(this.ctx.packages, ".");
        this.issues.push(...(result.issues ?? []));
        this.packages = result.value;
      }
      return this.packages;
    });
  }

  root() {
    return Effect.gen({ self: this }, function* () {
      if (this.owner === undefined) {
        const result = yield* this.read.get(this.ctx.owner, this.file.path);
        this.issues.push(...(result.issues ?? []));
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

function resolve(ctx: Resolver, edge: ImportEdge, index: RustIndex) {
  switch (ctx.file.language) {
    case "python":
      return python(ctx, edge.specifier);
    case "rust":
      return Effect.gen(function* () {
        return rustTarget(index, edge, yield* ctx.workspace());
      });
    case "typescript":
      return javascript(ctx, edge);
  }
}

const globalScope = Effect.fnUntraced(function* (ctx: Resolver) {
  if (!ctx.file.globalScript) return;
  const data = yield* nearestConfig(ctx.view, ctx.read, ctx.file.path, ctx.gaps);
  if (data?.compilerOptions.moduleDetection !== "force")
    ctx.gaps.push(
      "Global script scope in " + ctx.file.path + " may participate without explicit imports",
    );
});

function unresolved(edge: ImportEdge, generated: GraphIssue | null) {
  if (edge.external || edge.to || edge.issue) return edge;
  if (generated) return { ...edge, issue: generated };
  const detail = "Unknown effects of unresolved import " + edge.specifier;
  return { ...edge, issue: issue(edge, "resolution", detail) };
}

export const resolveImports = Effect.fnUntraced(function* (
  context: Context,
  file: FileFacts,
  initial: readonly GraphIssue[],
  assignment: RoleAssignment,
  index: RustIndex,
  role: Graph["role"],
) {
  const issues = [...initial];
  const ctx = new Resolver(context, file, issues);
  yield* globalScope(ctx);
  const imports: ImportEdge[] = [];
  for (const edge of file.imports) {
    ctx.missing.clear();
    const target = yield* resolve(ctx, edge, index);
    const generated = yield* generatedInput(ctx, edge, target, role);
    const resolved = unresolved({ ...edge, ...target, usage: usage(edge, assignment) }, generated);
    if (resolved.issue) issues.push(resolved.issue);
    if (file.language === "typescript")
      yield* validateImport(ctx.view, ctx.read, resolved, ctx.gaps);
    imports.push(resolved);
  }
  for (const gap of ctx.gaps)
    issues.push(issue({ path: file.path, line: 1, column: 1 }, "resolution", gap));
  return { value: imports, ...grouped(issues) };
});

const generatedInput = Effect.fnUntraced(function* (
  ctx: Resolver,
  edge: ImportEdge,
  target: Pick<ImportEdge, "to" | "external">,
  role: Graph["role"],
) {
  if (target.to || target.external || ctx.file.language !== "typescript") return null;
  const manifest = yield* ctx.read.get(ctx.view.generated, ".");
  const missing = manifest.find(({ path, entry }) => !entry && ctx.missing.has(path));
  if (missing) {
    const detail =
      "needs " +
      missing.path +
      ". Run the repository's generator and rerun tenet check --all --mechanical.";
    return issue(edge, "generated_input", detail, {
      origin: "declared_generated",
      input: missing.path,
    });
  }
  if (!edge.specifier.startsWith(".")) return null;
  const path = posix.join(posix.dirname(edge.path), edge.specifier);
  if (!repoPath(path) || path === ".") return null;
  if ((yield* ctx.read.get(role, path)).value.role !== "generated") return null;
  const detail =
    "missing generated input " + path + ". Check the generator and [roles] declaration.";
  return issue({ path, line: 1, column: 1 }, "generated_input", detail);
});
