import { Effect, Schema } from "effect";
import { posix } from "node:path";
import { PackValidationError, packError, validate } from "./errors.ts";
import { compilerFiles, executionTargets, explicitRoles, Tool } from "../contracts/index.ts";
import type * as C from "../contracts/index.ts";
import { type Adapter, Diagnostics } from "./diagnostics.ts";
import { under } from "./inspection.ts";
import { oxlint } from "./typescript/oxlint.ts";
import { oxfmt, formattable, emptySelection } from "./typescript/oxfmt.ts";
import { projectFiles, tsc } from "./typescript/tsc.ts";
import { ruff } from "./python/ruff.ts";
import { ty } from "./python/ty.ts";
import { clippy } from "./rust/clippy.ts";
import { rustfmt } from "./rust/rustfmt.ts";
import { cargo, cargoProject, cargoFiles } from "./rust/cargo.ts";

const adapters: Record<C.Tool, Adapter> = { oxlint, oxfmt, tsc, ruff, ty, clippy, rustfmt, cargo };

function directory(target: string) {
  return /(?:^|\/)(?:package\.json|tsconfig\.json|pyproject\.toml|Cargo\.toml)$/u.test(target)
    ? posix.dirname(target)
    : target;
}

type Index = {
  files: readonly string[];
  targets: Map<C.Tool, ReturnType<typeof executionTargets>>;
  projections: Map<string, readonly string[]>;
};

const indexes = new WeakMap<C.Analysis["snapshot"], Map<string, Index>>();

function indexFor(snapshot: C.Analysis["snapshot"], files: readonly string[]) {
  const byPaths = indexes.getOrInsertComputed(snapshot, () => new Map());
  return byPaths.getOrInsertComputed(JSON.stringify(files), () => ({
    files: Object.freeze([...files]),
    targets: new Map(),
    projections: new Map(),
  }));
}

function inputsFor(tool: C.Tool, files: readonly string[], cwd: string) {
  if (tool === "tsc" || tool === "oxlint" || tool === "oxfmt") {
    return files.filter(
      (path) =>
        /\.(?:[cm]?[jt]s|[jt]sx|json[5c]?|lock)$/u.test(path) ||
        /(?:^|\/)(?:pnpm-lock\.yaml|pnpm-workspace\.yaml|\.gitignore|\.prettierignore|\.eslintignore|\.editorconfig)$/u.test(
          path,
        ) ||
        (tool === "oxfmt" && formattable.test(path)),
    );
  }
  return files.filter((path) => {
    if (path.startsWith(under(cwd, ""))) return true;
    const parent = posix.dirname(path);
    return under(cwd, "").startsWith(under(parent, "")) && /\.(?:toml|lock)$/u.test(path);
  });
}

const formatterPaths = Effect.fnUntraced(function* (
  ctx: C.Analysis,
  files: readonly string[],
  roots: ReadonlyMap<string, unknown>,
  cwd: string,
) {
  const candidates = files.filter((path) => {
    if (!formattable.test(path)) return false;
    let dir = posix.dirname(path);
    while (dir !== "." && !roots.has(dir)) dir = posix.dirname(dir);
    return dir === cwd;
  });
  const explicit = explicitRoles(ctx.policy.config?.roles);
  const authored: string[] = [];
  for (const path of candidates) {
    const role = explicit(path)[0] ?? (yield* ctx.read.get(ctx.graph.role, path)).value.role;
    if (role !== "generated") authored.push(path);
  }
  return authored;
});

// Repository-wide Node targets share the same read-only projection and its full manifest.
const planFiles = Effect.fnUntraced(function* (
  ctx: C.Analysis,
  tool: C.Tool,
  index: Index,
  cwd: string,
  config: string | null,
) {
  const node = tool === "tsc" || tool === "oxlint" || tool === "oxfmt";
  const projection = node && ctx.workspace ? "oxfmt" : tool;
  const key = node ? projection : JSON.stringify([tool, cwd]);
  const inputs = index.projections.getOrInsertComputed(key, () =>
    Object.freeze(inputsFor(projection, index.files, cwd)),
  );
  if (!ctx.workspace && tool === "tsc" && config)
    return Object.freeze(yield* projectFiles(ctx, cwd, inputs));
  return inputs;
});

export const plan = Effect.fn("tenet.packs.plan")(function* (ctx: C.Analysis, item: C.Obligation) {
  const { read, snapshot } = ctx;
  if (item.binding.kind !== "native")
    return yield* new PackValidationError({ message: "Expected a native tool" });
  const { tool } = item.binding;
  const cwd = directory(yield* snapshot.list.input(item.target));
  const pathsInView =
    tool === "tsc" ? yield* compilerFiles(ctx) : yield* read.get(snapshot.glob, "**/*");
  const index = indexFor(snapshot, pathsInView);
  const { files } = index;
  const targets = index.targets.getOrInsertComputed(tool, () => executionTargets(tool, files));
  const target = targets.get(cwd);
  if (!target)
    return yield* new PackValidationError({ message: "No " + tool + " sources for " + cwd });
  const inputs = tool === "oxfmt" ? yield* formatterPaths(ctx, files, targets, cwd) : target.paths;
  const paths = inputs.map((path) => "./" + posix.relative(cwd, path));
  if (tool === "cargo" || tool === "clippy" || tool === "rustfmt") {
    const project = yield* cargoProject(ctx, cwd);
    const sources = yield* cargoFiles(ctx, files);
    const argv = adapters[tool].argv(paths, target.config);
    if (tool === "rustfmt")
      return {
        cwd,
        files: sources,
        argv: [...argv, "--edition", project.edition],
      } satisfies C.Invocation;
    return { cwd: project.root, files: sources, argv };
  }
  return {
    cwd,
    files: yield* planFiles(ctx, tool, index, cwd, target.config),
    argv: adapters[tool].argv(paths, target.config),
  } satisfies C.Invocation;
}, Effect.mapError(packError));

function localize(path: string, cwd: string) {
  const relative = posix.normalize(path.replaceAll("\\", "/"));
  if (posix.isAbsolute(relative)) return relative.replace(/^.*\/repo\//u, "");
  if (relative.startsWith(under(cwd, ""))) return relative;
  return posix.join(cwd, relative);
}

function observation(
  item: C.Obligation,
  report: Diagnostics,
  code: number,
  roots: Set<string>,
): C.Observation {
  const { tool } = report;
  const support = { tool, code, target: item.target };
  if (item.binding.kind !== "native" || item.binding.tool !== tool)
    return { id: item.id, support, failures: [], gap: "Tool does not match obligation" };
  const failures: C.Defect[] = [];
  for (const [index, defect] of report.failures.entries()) {
    const owner = report.owners.get(index);
    if (owner !== undefined) {
      if (owner === directory(item.target)) failures.push(defect);
      continue;
    }
    if (roots.size === 1)
      failures.push({ ...defect, path: localize(defect.path, directory(item.target)) });
    else if (defect.path.startsWith(under(directory(item.target), ""))) failures.push(defect);
  }
  const gap = packageGap(report, code, failures);
  return { id: item.id, support, failures, gap };
}

function packageGap(report: Diagnostics, code: number, failures: C.Defect[]) {
  if (code !== 0 && !failures.length) return report.gap ?? "No successful package result";
  return report.gap;
}

function parse(tool: C.Tool, out: C.Output) {
  const report = new Diagnostics(tool);
  if (tool === "oxfmt" && emptySelection(out)) return report;
  adapters[tool].parse(out, report);
  if (out.code !== 0 && !report.failures.length)
    report.gap ??= tool + " exited " + out.code + " without diagnostics";
  if (out.stderr.trim() && !["tsc", "ty", "cargo", "clippy"].includes(tool))
    report.gap ??= "Unexpected " + tool + " stderr";
  return report;
}

const Output = Schema.Struct({ code: Schema.Int, stdout: Schema.String, stderr: Schema.String });

export const decode = Effect.fn("tenet.packs.decode")(function* (
  tool: C.Tool,
  out: C.Output,
  items: readonly C.Obligation[],
) {
  yield* validate(Tool, tool);
  yield* validate(Output, out);
  const report = parse(tool, out);
  const roots = new Set(items.map((item) => directory(item.target)));
  for (const owner of report.owners.values())
    if (!roots.has(owner)) report.gap ??= "Cargo diagnostic outside the selected packages";
  if (
    roots.size > 1 &&
    report.failures.some(
      (d) => !items.some((item) => d.path.startsWith(under(directory(item.target), ""))),
    )
  )
    report.gap ??= "Diagnostic outside the selected package roots";
  return items.map((item) => observation(item, report, out.code, roots));
});
