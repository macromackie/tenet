import { Effect, Schema } from "effect";
import { posix } from "node:path";
import { PackValidationError, packError, validate } from "./errors.ts";
import { executionTargets, Tool } from "../contracts/index.ts";
import type * as C from "../contracts/index.ts";
import { type Adapter, Diagnostics } from "./diagnostics.ts";
import { under } from "./inspection.ts";
import { oxlint } from "./typescript/oxlint.ts";
import { oxfmt, formattable } from "./typescript/oxfmt.ts";
import { tsc } from "./typescript/tsc.ts";
import { ruff } from "./python/ruff.ts";
import { ty } from "./python/ty.ts";
import { clippy } from "./rust/clippy.ts";
import { rustfmt } from "./rust/rustfmt.ts";
import { cargo } from "./rust/cargo.ts";

const adapters: Record<C.Tool, Adapter> = { oxlint, oxfmt, tsc, ruff, ty, clippy, rustfmt, cargo };

function directory(target: string) {
  return /(?:^|\/)(?:package\.json|tsconfig\.json|pyproject\.toml|Cargo\.toml)$/u.test(target)
    ? posix.dirname(target)
    : target;
}

function inputsFor(tool: C.Tool, files: readonly string[], cwd: string) {
  if (tool === "tsc" || tool === "oxlint" || tool === "oxfmt") {
    return files.filter(
      (path) =>
        /\.(?:[cm]?[jt]s|[jt]sx|json[5c]?|lock)$/u.test(path) ||
        /(?:^|\/)(?:\.gitignore|\.prettierignore|\.eslintignore|\.editorconfig)$/u.test(path) ||
        (tool === "oxfmt" && formattable.test(path)),
    );
  }
  return files.filter((path) => {
    if (path.startsWith(under(cwd, ""))) return true;
    const parent = posix.dirname(path);
    return under(cwd, "").startsWith(under(parent, "")) && /\.(?:toml|lock)$/u.test(path);
  });
}

function formatterPaths(
  files: readonly string[],
  roots: ReadonlyMap<string, unknown>,
  cwd: string,
) {
  return files.filter((path) => {
    if (!formattable.test(path)) return false;
    let dir = posix.dirname(path);
    while (dir !== "." && !roots.has(dir)) dir = posix.dirname(dir);
    return dir === cwd;
  });
}

export const plan = Effect.fn("tenet.packs.plan")(function* (ctx: C.Analysis, item: C.Obligation) {
  const { read, snapshot } = ctx;
  if (item.binding.kind !== "native")
    return yield* new PackValidationError({ message: "Expected a native tool" });
  const { tool } = item.binding;
  const cwd = directory(yield* snapshot.list.input(item.target));
  const files = yield* read.get(snapshot.glob, "**/*");
  const targets = executionTargets(tool, files);
  const target = targets.get(cwd);
  if (!target)
    return yield* new PackValidationError({ message: "No " + tool + " sources for " + cwd });
  const inputs = tool === "oxfmt" ? formatterPaths(files, targets, cwd) : target.paths;
  const paths = inputs.map((path) => "./" + posix.relative(cwd, path));
  return {
    cwd,
    files: inputsFor(tool, files, cwd),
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
  for (const defect of report.failures) {
    if (roots.size === 1)
      failures.push({ ...defect, path: localize(defect.path, directory(item.target)) });
    else if (defect.path.startsWith(under(directory(item.target), ""))) failures.push(defect);
  }
  return { id: item.id, support, failures, gap: report.gap };
}

function parse(tool: C.Tool, out: C.Output) {
  const report = new Diagnostics(tool);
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
  if (
    roots.size > 1 &&
    report.failures.some(
      (d) => !items.some((item) => d.path.startsWith(under(directory(item.target), ""))),
    )
  )
    report.gap ??= "Diagnostic outside the selected package roots";
  return items.map((item) => observation(item, report, out.code, roots));
});
