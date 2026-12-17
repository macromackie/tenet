import { Effect } from "effect";
import { posix } from "node:path";
import { invalid, toolsError } from "./errors.ts";
import { compilerProjection, executionTargets, explicitRoles } from "../contracts/index.ts";
import type * as C from "../contracts/index.ts";
import { type Adapter, Diagnostics } from "./diagnostics.ts";
import { under } from "./inspection.ts";
import { oxlint, oxlintExclusions, checkOxlintCoverage } from "./typescript/oxlint.ts";
import { oxfmt, formattable, formatterGuidance } from "./typescript/oxfmt.ts";
import { projectFiles, tsc, type External } from "./typescript/tsc.ts";
import { ruff } from "./python/ruff.ts";
import { ty } from "./python/ty.ts";
import { clippy } from "./rust/clippy.ts";
import { formatterSelection } from "./rust/formatter-selection.ts";
import { rustfmt } from "./rust/rustfmt.ts";
import { cargo, cargoProject, cargoFiles } from "./rust/cargo.ts";

import type { Output, Failure } from "./diagnostics.ts";
import type { Invocation } from "./diagnostics.ts";
import type { Diagnostic } from "./receipt.ts";
import { coverage } from "./coverage.ts";

const adapters: Record<C.Tool, Adapter> = { oxlint, oxfmt, tsc, ruff, ty, clippy, rustfmt, cargo };

const compilerInputs = new WeakMap<readonly string[], readonly string[]>();
function inputsFor(tool: C.Tool, files: readonly string[], cwd: string) {
  if (tool !== "tsc" || !Object.isFrozen(files)) return filterInputs(tool, files, cwd);
  return compilerInputs.getOrInsertComputed(files, () =>
    Object.freeze(filterInputs(tool, files, cwd)),
  );
}

function filterInputs(tool: C.Tool, files: readonly string[], cwd: string) {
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
  ctx: C.View,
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
    const role = explicit(path)[0] ?? (yield* ctx.graph.role(path)).value.role;
    if (role !== "generated") authored.push(path);
  }
  return authored;
});

export type NativeInvocation = Invocation & {
  formatter?: NonNullable<import("../sandbox/index.ts").Command["formatter"]>;
  projection?: { files: readonly string[]; external: readonly External[] };
};

export const nativeInvocation = Effect.fn("tenet.tools.nativeInvocation")(function* (
  ctx: C.View,
  tool: C.Tool,
  item: C.Subject,
): Effect.fn.Return<NativeInvocation, import("./errors.ts").ReadError> {
  const snapshot = tool === "tsc" ? compilerProjection(ctx.snapshot) : ctx.snapshot;
  const all = snapshot.glob("**/*");
  const targets = executionTargets(tool, ctx.snapshot.glob("**/*"));
  const target = targets.get(item.target);
  if (!target) return yield* invalid("Missing " + tool + " sources in " + item.target);
  const { root, config } = target;
  const authored = yield* selected(ctx, tool, targets, root, target.paths);
  if (!authored.length) return yield* invalid("No eligible sources in " + root);
  const paths = authored.map((path) => "./" + posix.relative(root, path));
  const argv = adapters[tool].argv(paths, config);
  const base = { snapshot, argv, cwd: root, checker: null, count: paths.length, sources: authored };
  if (["cargo", "clippy", "rustfmt"].includes(tool)) {
    const project = yield* cargoProject(ctx, root);
    const files = yield* cargoFiles(ctx, all);
    if (tool === "rustfmt") {
      const formatter = yield* formatterSelection(snapshot, root, project.root);
      return { ...base, files, formatter, argv: [...argv, "--edition", project.edition] };
    }
    return { ...base, files, cwd: project.root };
  }
  const inputs = inputsFor(tool, all, root);
  if (tool === "oxlint" && config) {
    const exclusions = yield* oxlintExclusions(snapshot, root, config, authored);
    return { ...base, files: inputs, exclusions };
  }
  if (tool === "tsc" && config) return { ...base, ...(yield* projectFiles(ctx, root, inputs)) };
  return { ...base, files: inputs };
}, Effect.mapError(toolsError));

const selected = Effect.fnUntraced(function* (
  ctx: C.View,
  tool: C.Tool,
  roots: ReadonlyMap<string, unknown>,
  root: string,
  files: string[],
) {
  if (tool === "tsc") return files;
  if (tool === "oxfmt") return yield* formatterPaths(ctx, ctx.snapshot.glob("**/*"), roots, root);
  const explicit = explicitRoles(ctx.policy.config?.roles);
  const authored = [];
  for (const path of files) {
    const role = explicit(path)[0] ?? (yield* ctx.graph.role(path)).value.role;
    if (role !== "generated") authored.push(path);
  }
  return authored;
});

function attribute(
  f: Failure,
  inv: Invocation,
  subjects: readonly C.Subject[],
  files: Set<string>,
): Diagnostic | null {
  const {
    path: raw,
    owner,
    line,
    column,
    code,
    anchor,
    observed,
    expected,
    consequence,
    guidance,
  } = f;
  const member =
    owner === undefined && subjects.length === 1
      ? subjects[0]
      : subjects.find((m) => m.target === owner);
  if (!member) return null;
  const path = localize(raw, owner, inv, files);
  if (!files.has(path)) return null;
  if (owner !== undefined && !path.startsWith(under(owner, ""))) return null;
  const location = { path, line, column, endLine: line, endColumn: column };
  return { subject: member.id, code, location, anchor, observed, expected, consequence, guidance };
}

export function nativeOutput(
  tool: C.Tool,
  inv: Invocation,
  subjects: readonly C.Subject[],
  out: Output,
) {
  const report = parse(tool, out, inv);
  const cargo = tool === "cargo" || tool === "clippy";
  const diagnostics: Diagnostic[] = [];
  const files = new Set(inv.files);
  for (const failure of report.failures) {
    const diagnostic = attribute(failure, inv, subjects, files);
    if (!diagnostic) {
      report.gap ??= "Unattributed " + tool + " diagnostic";
      continue;
    }
    if (tool === "oxfmt" && diagnostic.location) {
      const guidance = formatterGuidance(inv, diagnostic.location.path);
      diagnostics.push({ ...diagnostic, guidance });
    } else diagnostics.push(diagnostic);
  }
  if (out.code === null) return { diagnostics, covered: [], gaps: [out.timeout] };
  return coverage(
    subjects.map((m) => m.id),
    subjects.map(({ id, target }) => {
      const matching = diagnostics.filter((d) => d.subject === id);
      const gaps = report.gap ? [report.gap] : [];
      if (out.code !== 0 && !matching.length)
        gaps.push(tool + " exited " + out.code + " without proof for " + id);
      if (cargo && !matching.length && !report.packages.has(target))
        gaps.push("Unverified Cargo member " + target);
      return { id, diagnostics: matching, gaps };
    }),
  );
}

function localize(raw: string, owner: string | undefined, inv: Invocation, files: Set<string>) {
  const absolute = posix.isAbsolute(raw);
  const local = absolute ? raw.replace(/^.*\/repo\//u, "") : posix.normalize(raw);
  return absolute ||
    owner !== undefined ||
    (files.has(local) && local.startsWith(under(inv.cwd, "")))
    ? local
    : posix.join(inv.cwd, local);
}

function parse(tool: C.Tool, out: Output, inv: Invocation) {
  const report = new Diagnostics(tool);
  adapters[tool].parse(out, report);
  if (out.code === null) return report;
  if (tool === "oxlint") checkOxlintCoverage(inv, report);

  if (out.stderr.trim() && !["tsc", "ty", "cargo", "clippy"].includes(tool))
    report.gap ??= "Unexpected " + tool + " stderr";
  const allowed = exitCodes(tool);
  if (!allowed.includes(out.code)) report.gap ??= "Unexpected " + tool + " exit " + out.code;
  return report;
}
function exitCodes(tool: C.Tool) {
  return tool === "cargo" || tool === "clippy" ? [0, 101] : tool === "tsc" ? [0, 1, 2] : [0, 1];
}
