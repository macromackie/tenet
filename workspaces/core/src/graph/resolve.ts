import { posix } from "node:path";
import { Effect, Schema } from "effect";
import type { Snapshot } from "../snapshot/index.ts";
import { nearestConfig } from "./tsconfig.ts";
import { issue, grouped } from "./errors.ts";
import { usage } from "./role-assignment.ts";
import type { RustIndex } from "./rust.ts";
import { resolvedMacro, rustTarget } from "./rust-modules.ts";
import type {
  GraphIssue,
  RoleAssignment,
  FileFacts,
  Graph,
  ImportEdge,
  PackageNode,
} from "./model.ts";
import { javascript } from "./javascript.ts";
import { repoPath } from "./packages.ts";
import { contents } from "./source.ts";

type Context = Pick<Graph, "packages" | "owner"> & { view: Snapshot };

export class Resolver {
  readonly view: Snapshot;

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
  }

  find(paths: readonly string[]) {
    for (const path of new Set(paths)) {
      if (!repoPath(path) || path === ".") continue;
      if (this.view.projectedFile(path)) return path;
      this.missing.add(path);
    }
    return null;
  }

  workspace() {
    return Effect.gen({ self: this }, function* () {
      if (!this.packages) {
        const result = yield* this.ctx.packages(".");
        this.issues.push(...(result.issues ?? []));
        this.packages = result.value;
      }
      return this.packages;
    });
  }

  root() {
    return Effect.gen({ self: this }, function* () {
      if (this.owner === undefined) {
        const result = yield* this.ctx.owner(this.file.path);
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
    return { to: ctx.find(pyCandidates(path)), external: false };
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
    const to = ctx.find(pyCandidates(posix.join(base, module)));
    if (to) return { to, external: false };
    if (
      first &&
      (ctx.view.file(posix.join(base, first)) || ctx.view.list(posix.join(base, first)).length)
    )
      local = true;
  }
  return { to: null, external: !local };
});

function resolve(ctx: Resolver, edge: ImportEdge, index: RustIndex) {
  switch (ctx.file.language) {
    case "python":
      return python(ctx, edge.specifier);
    case "rust":
      return Effect.gen(function* () {
        return rustTarget({ index, edge, packages: yield* ctx.workspace(), missing: ctx.missing });
      });
    case "typescript":
      return javascript(ctx, edge);
  }
}

const globalScope = Effect.fnUntraced(function* (ctx: Resolver) {
  if (!ctx.file.globalScript) return;
  const data = yield* nearestConfig(ctx.view, ctx.file.path, ctx.gaps);
  if (data?.compilerOptions.moduleDetection !== "force")
    ctx.gaps.push(
      "Global script scope in " + ctx.file.path + " may participate without explicit imports",
    );
});

function unresolved(edge: ImportEdge, generated: GraphIssue | null) {
  if (edge.external || edge.to || edge.issue) return edge;
  if (generated) return { ...edge, issue: generated };
  const detail = "Unknown effects of unresolved import " + edge.specifier;
  return { ...edge, issue: issue({ at: edge, kind: "resolution", detail }) };
}

export const resolveImports = Effect.fnUntraced(function* (
  context: Context,
  file: FileFacts,
  initial: readonly GraphIssue[],
  assignment: RoleAssignment,
  index: RustIndex,
  role: Graph["role"],
) {
  const issues = initial.filter((item) => !resolvedMacro(index, item));
  const ctx = new Resolver(context, file, issues);
  yield* globalScope(ctx);
  const imports: ImportEdge[] = [];
  for (const edge of file.imports) {
    ctx.missing.clear();
    const target = yield* resolve(ctx, edge, index);
    const generated = yield* generatedInput(ctx, edge, target, role);
    const resolved = unresolved(
      { ...edge, ...target, usage: usage(edge, assignment), candidates: [...ctx.missing].sort() },
      generated,
    );
    if (resolved.issue) issues.push(resolved.issue);
    if (file.language === "typescript")
      yield* validateImport({ view: ctx.view, edge: resolved, gaps: ctx.gaps });
    imports.push(resolved);
  }
  for (const gap of ctx.gaps)
    issues.push(
      issue({ at: { path: file.path, line: 1, column: 1 }, kind: "resolution", detail: gap }),
    );
  return { value: imports, ...grouped(issues) };
});

const generatedInput = Effect.fnUntraced(function* (
  ctx: Resolver,
  edge: ImportEdge,
  target: Pick<ImportEdge, "to" | "external">,
  role: Graph["role"],
) {
  if (target.to || target.external || ctx.file.language !== "typescript") return null;
  const manifest = ctx.view.manifest.members.filter((m) => m.lane === "generated");
  const missing = manifest.find(({ path, entry }) => !entry && ctx.missing.has(path));
  if (missing) {
    const detail =
      "needs " + missing.path + ". Run the repository's generator and rerun tenet check --all.";
    return issue({
      at: edge,
      kind: "generated_input",
      detail,
      provenance: {
        origin: "declared_generated",
        input: missing.path,
      },
    });
  }
  if (!edge.specifier.startsWith(".")) return null;
  const path = posix.join(posix.dirname(edge.path), edge.specifier);
  if (!repoPath(path) || path === ".") return null;
  if ((yield* role(path)).value.role !== "generated") return null;
  const detail =
    "missing generated input " + path + ". Check the generator and [roles] declaration.";
  return issue({ at: { path, line: 1, column: 1 }, kind: "generated_input", detail });
});

const decode = Schema.decodeUnknownEffect(Schema.fromJsonString(Schema.Json));

type JsonInput = { view: Snapshot; path: string; gaps: string[] };
const data = Effect.fnUntraced(function* ({ view, path, gaps }: JsonInput) {
  const text = yield* contents({ view, path, gaps });
  if (text === null) return;
  return yield* decode(text).pipe(
    Effect.catch(() => {
      gaps.push(path + ": invalid JSON");
      return Effect.succeed(undefined);
    }),
  );
});

type Validation = Pick<JsonInput, "view" | "gaps"> & { edge: ImportEdge };
const validateImport = Effect.fnUntraced(function* ({ view, edge, gaps }: Validation) {
  const { to, kind, specifier } = edge;
  if (!to?.endsWith(".json")) return;
  if (kind === "dynamic" || kind === "require") {
    gaps.push(edge.path + ":" + edge.line + " non-static JSON import " + specifier);
    return;
  }
  yield* data({ view, path: to, gaps });
});

const shared = ["slice", "includes", "indexOf", "lastIndexOf"];
const arrayMethods = new Set([
  ...shared,
  "map",
  "filter",
  "find",
  "some",
  "every",
  "reduce",
  "forEach",
  "join",
  "at",
]);
const stringMethods = new Set([...shared, "trim", "split", "replace", "startsWith", "endsWith"]);
// Only a method on a proven data receiver can be invoked without a code origin.
type Receiver = Pick<JsonInput, "view" | "path"> & { symbol: string };
export const dataMethod = Effect.fnUntraced(function* ({ view, path, symbol }: Receiver) {
  const parts = symbol.split(".");
  if (parts[0] === "default") parts.shift();
  const method = parts.pop();
  if (!method) return false;
  let value: Schema.Json | undefined = yield* data({ view, path, gaps: [] });
  for (const key of parts) {
    if (!value || typeof value !== "object" || !Object.hasOwn(value, key)) return false;
    value = Object.entries<Schema.Json>(value).find(([name]) => name === key)?.[1];
  }
  if (typeof value === "string") return stringMethods.has(method);
  return Array.isArray(value) && arrayMethods.has(method);
});
