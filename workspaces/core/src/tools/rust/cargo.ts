import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { contents } from "../inspection.ts";
import { ToolValidationError, validationError } from "../errors.ts";

import { type Adapter, type Diagnostics, Position, Text } from "../diagnostics.ts";
import type { View } from "../../contracts/index.ts";

const Span = Schema.Struct({
  file_name: Text,
  line_start: Position,
  column_start: Position,
  is_primary: Schema.optionalKey(Schema.Boolean),
});
const Diagnostic = Schema.Struct({
  level: Schema.Literals(["error", "warning"]),
  message: Text,
  code: Schema.optionalKey(Schema.NullOr(Schema.Struct({ code: Text }))),
  spans: Schema.Array(Span),
});
const Message = Schema.fromJsonString(
  Schema.Union([
    Schema.Struct({
      reason: Schema.Literal("compiler-message"),
      package_id: Schema.optionalKey(Text),
      message: Schema.Union([
        Diagnostic,
        Schema.Struct({ level: Schema.Literals(["note", "help", "failure-note"]) }),
      ]),
    }),
    Schema.Struct({ reason: Schema.Literal("build-finished"), success: Schema.Boolean }),
    Schema.Struct({
      reason: Schema.Literals(["compiler-artifact", "build-script-executed"]),
      package_id: Text,
    }),
  ]),
);

function diagnostic(report: Diagnostics, message: typeof Diagnostic.Type, id?: string) {
  const at = message.spans.find((span) => span.is_primary) ??
    message.spans[0] ?? { file_name: "Cargo.toml", line_start: 1, column_start: 1 };
  const path = at.file_name;
  const owner = packageRoot(id);
  if (owner === undefined) {
    report.gap = "Unattributed Cargo diagnostic";
    return;
  }
  report.add({
    path: memberPath(owner, path),
    line: at.line_start,
    column: at.column_start,
    code: message.code?.code ?? report.tool,
    message: message.message,
    severity: message.level,
    owner,
  });
}

function messages({ report, out }: Parameters<Adapter["parse"]>[0]) {
  let finished = false;
  report.lines(out.stdout, (line) => {
    if (finished) return report.malformed();
    const row = report.read(Message, line);
    if (!row) return;
    if (row.reason === "compiler-message" && "spans" in row.message)
      diagnostic(report, row.message, row.package_id);
    if (row.reason === "compiler-artifact") {
      const root = packageRoot(row.package_id);
      recordPackage(root, report);
    }
    if (row.reason === "build-finished") {
      if (row.success !== (out.code === 0)) report.malformed();

      finished = true;
      if (!row.success && !report.failures.length) report.gap = "Build failed without diagnostics";
    }
  });
  if (!finished) report.gap ??= "Missing Cargo build status";
}

const workspaceFlags = ["--workspace", "--all-targets", "--frozen", "--message-format=json"];

export const clippy: Adapter = {
  argv: () => ["cargo", "clippy", ...workspaceFlags, "--", "-D", "warnings"],
  parse: messages,
};

export const cargo: Adapter = {
  argv: () => ["cargo", "check", ...workspaceFlags],
  parse: messages,
};

function packageRoot(id: string | undefined) {
  if (!id?.startsWith("path+file://")) return;
  const url = URL.parse(id.slice(5));
  if (!url) return;
  const path = url.pathname.split("/repo/").at(1);
  if (!path) return url.pathname.endsWith("/repo") ? "." : undefined;
  const decoded = Schema.decodeUnknownOption(Schema.StringFromUriComponent)(path);
  return decoded._tag === "Some" ? decoded.value : undefined;
}

function memberPath(owner: string, path: string) {
  if (posix.isAbsolute(path)) return path.replace(/^.*\/repo\//u, "");
  const parts = owner.split("/");
  for (let start = 0; start < parts.length; start++) {
    const prefix = parts.slice(start).join("/") + "/";
    if (path.startsWith(prefix)) return posix.join(owner, path.slice(prefix.length));
  }
  return posix.join(owner, path);
}

const edition = Schema.Literals(["2015", "2018", "2021", "2024"]);
const patterns = Schema.optionalKey(Schema.Array(Schema.String));
const manifest = Schema.Struct({
  package: Schema.optionalKey(
    Schema.Struct({
      workspace: Schema.optionalKey(Schema.String),
      edition: Schema.optionalKey(
        Schema.Union([edition, Schema.Struct({ workspace: Schema.Literal(true) })]),
      ),
    }),
  ),
  workspace: Schema.optionalKey(
    Schema.Struct({
      members: patterns,
      exclude: patterns,
      package: Schema.optionalKey(Schema.Struct({ edition: Schema.optionalKey(edition) })),
    }),
  ),
});

const metadata = Effect.fnUntraced(function* ({ snapshot }: View, dir: string) {
  const path = posix.join(dir, "Cargo.toml");
  const text = yield* contents(snapshot, snapshot.file(path));
  if (text === null) return;
  const raw = yield* Effect.try({
    try: () => Bun.TOML.parse(text),
    catch: (cause) => new ToolValidationError({ message: "Invalid " + path, cause }),
  });
  return yield* Schema.decodeUnknownEffect(manifest)(raw).pipe(Effect.mapError(validationError));
});

function memberOf(
  root: string,
  cwd: string,
  workspace: NonNullable<typeof manifest.Type.workspace>,
) {
  const relative = posix.relative(root, cwd);
  const matches = (pattern: string) =>
    new Bun.Glob(posix.normalize(pattern).replace(/\/$/u, "")).match(relative);
  return !workspace.exclude?.some(matches) && workspace.members?.some(matches);
}

const workspaceFor = Effect.fnUntraced(function* (ctx: View, cwd: string, parent?: string) {
  if (parent) {
    const root = posix.join(cwd, parent);
    const workspace = (yield* metadata(ctx, root))?.workspace;
    if (!workspace)
      return yield* new ToolValidationError({ message: "Missing Cargo workspace " + root });
    return { root, workspace };
  }
  for (let dir = cwd; dir !== ".";) {
    dir = posix.dirname(dir);
    const workspace = (yield* metadata(ctx, dir))?.workspace;
    if (workspace && memberOf(dir, cwd, workspace)) return { root: dir, workspace };
  }
  return { root: cwd, workspace: undefined };
});

export const cargoProject = Effect.fnUntraced(function* (ctx: View, cwd: string) {
  const member = yield* metadata(ctx, cwd);
  const { root, workspace } = member?.workspace
    ? { root: cwd, workspace: member.workspace }
    : yield* workspaceFor(ctx, cwd, member?.package?.workspace);
  const version = yield* editionFor(member?.package?.edition, workspace);
  return { root, edition: version };
});

type Package = NonNullable<typeof manifest.Type.package>;
function editionFor(declared: Package["edition"], workspace: typeof manifest.Type.workspace) {
  if (typeof declared !== "object") return Effect.succeed(declared ?? "2015");
  const version = workspace?.package?.edition;
  if (!version)
    return Effect.fail(new ToolValidationError({ message: "Missing workspace edition" }));
  return Effect.succeed(version);
}

const rustInput =
  /(?:\.rs|(?:^|\/)(?:Cargo\.(?:toml|lock)|rust-toolchain(?:\.toml)?|\.?(?:rustfmt|clippy)\.toml|\.cargo\/config(?:\.toml)?))$/u;
const nodeDependency =
  /(?:^|\/)(?:node_modules(?:\/|$)|(?:bun\.lockb?|pnpm-lock\.yaml|package-lock\.json|yarn\.lock)$)/u;

function references(paths: Set<string>, file: string, text: string) {
  const base = posix.dirname(file);
  const build = posix.basename(file) === "build.rs";
  const literals = build
    ? /"(?:cargo:{1,2}rerun-if-changed=)?([^"\n]+)"/gu
    : /\binclude(?:_bytes|_str)?!\s*\(\s*(?:r#*)?"([^"\n]+)"/gu;
  for (const [, path] of text.matchAll(literals)) {
    if (path && !posix.isAbsolute(path)) paths.add(posix.join(base, path).replace(/\/$/u, ""));
  }
}

function referenced(paths: Set<string>, file: string) {
  for (let path = file; path !== "."; path = posix.dirname(path)) {
    if (paths.has(path)) return true;
  }
  return false;
}

export const cargoFiles = Effect.fnUntraced(function* (
  { snapshot }: View,
  files: readonly string[],
) {
  const candidates = files.filter((path) => !nodeDependency.test(path));
  const inputs = new Set(candidates.filter((path) => rustInput.test(path)));
  const assets = new Set<string>();
  let migrations = false;
  for (const path of inputs) {
    if (!path.endsWith(".rs")) continue;
    const text = yield* contents(snapshot, snapshot.file(path));
    if (text === null) continue;
    references(assets, path, text);
    if (posix.basename(path) === "build.rs" && /migrations?|\.sql/iu.test(text)) migrations = true;
  }
  // Build scripts can assemble migration paths at runtime or enumerate a directory.
  return candidates.filter(
    (path) => inputs.has(path) || referenced(assets, path) || (migrations && path.endsWith(".sql")),
  );
});

function recordPackage(root: string | undefined, report: Diagnostics) {
  if (root !== undefined) report.packages.add(root);
}
