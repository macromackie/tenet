import { posix } from "node:path";
import { Effect } from "effect";
import type { RoleAssignment } from "./file-schema.ts";
import { testOnly } from "./rust-items.ts";
import type { Snapshot } from "../../snapshot/index.ts";
import { graphError, GraphInvalidError } from "./errors.ts";
import { contents } from "./source.ts";

export type FileRole = RoleAssignment["role"];

const marker = /@generated\b|\bauto-generated\b|\bdo not edit\b/iu;
const lockfiles = new Set([
  "bun.lock",
  "bun.lockb",
  "pnpm-lock.yaml",
  "package-lock.json",
  "yarn.lock",
  "Cargo.lock",
  "uv.lock",
  "mise.lock",
  "MODULE.bazel.lock",
  ".terraform.lock.hcl",
]);

export function isLockfile(path: string) {
  return lockfiles.has(posix.basename(path));
}

export function generatedHeader(text: string) {
  let block = false;
  for (const raw of text.split(/\r\n?|\n/u, 10)) {
    const line = raw.trimStart();
    if (/^(?:$|#!)/u.test(line)) continue;
    if (line.startsWith("/*")) block = true;
    if (block) {
      const end = line.indexOf("*/");
      if (marker.test(end < 0 ? line : line.slice(0, end))) return true;
      if (end >= 0) block = false;
    } else if (/^(?:\/\/|#|<!--|--)/u.test(line)) {
      if (marker.test(line)) return true;
    } else break;
  }
  return false;
}

function generatedPattern(line: string, root: string) {
  const [pattern, ...attributes] = line.trim().split(/\s+/u);
  if (!pattern || /^[#!]/u.test(pattern)) return;
  const flag = attributes.findLast((a) =>
    /^[-!]?(?:linguist-)?generated(?:=(?:true|false))?$/u.test(a),
  );
  if (!flag) return;
  const glob = pattern.includes("/") ? pattern.replace(/^\//u, "") : "**/" + pattern;
  const negative = /^[-!]|=false$/u.test(flag);
  return (negative ? "!" : "") + posix.join(root, glob);
}

export const readGeneratedPatterns = Effect.fn("tenet.graph.readGeneratedPatterns")(function* (
  view: Snapshot,
) {
  const patterns: string[] = [];
  const files = view.glob("**/.gitattributes");
  for (const file of [...files].sort((a, b) => a.split("/").length - b.split("/").length)) {
    const gaps: string[] = [];
    const text = yield* contents({ view, path: file, gaps });
    if (text === null) return yield* new GraphInvalidError({ message: gaps.join(", ") });
    for (const line of text.split(/\r?\n/u)) {
      const pattern = generatedPattern(line, posix.dirname(file));
      if (pattern) patterns.push(pattern);
    }
  }
  return patterns;
}, Effect.mapError(graphError));

function generatedPath(path: string, patterns: readonly string[]) {
  const last = patterns.findLast((pattern) => new Bun.Glob(pattern.replace(/^!/u, "")).match(path));
  return last !== undefined && !last.startsWith("!");
}

const rules: readonly [RegExp, FileRole][] = [
  [/(?:^|\/)(?:tests?|testing|__tests__|fixtures|smoke)\/|\.(?:test|spec)\.[^/]+$/u, "test"],
  [/(?:_tests?|\.test)\.rs$/u, "test"],
  [/(?:^|\/)(?:BUILD(?:\.bazel)?|MODULE\.bazel)$|\.(?:bzl|tf)$/u, "config"],
  [/(?:^|\/)build\.rs$/u, "tooling"],
  [/^(?:(?:apps|packages)\/[^/]+\/)?dev\.[cm]?[jt]s$/u, "tooling"],
  [/(?:^|\/)\.storybook\/|\.stor(?:y|ies)\.[^/]+$/u, "story"],
  [/(?:^|\/)(?:\.config|\.github|scripts|mise-tasks|tooling|lint)\//u, "tooling"],
  [
    /\.config\.[cm]?[jt]s$|\.d\.[cm]?ts$|(?:^|\/)(?:\.dependency-cruiser\.|knip\.json|sgconfig\.|tsconfig[^/]*\.json$)/u,
    "config",
  ],
];

export function classifyFileRole(
  path: string,
  text = "",
  gitattributes: readonly string[] = [],
): FileRole {
  return roleAssignment(path, text, gitattributes).role;
}

type RoleContent = string | { generated: boolean; rustTest?: boolean };

function generated(path: string, text: RoleContent, patterns: readonly string[]) {
  return (
    /\.(?:gen|generated)(?:\.[^/]+)?$/u.test(path) ||
    (typeof text === "string" ? generatedHeader(text) : text.generated) ||
    generatedPath(path, patterns)
  );
}

function rustTest(content: RoleContent) {
  return typeof content === "string" ? testOnly(content) : content.rustTest;
}

export function roleAssignment(
  path: string,
  text: RoleContent = "",
  gitattributes: readonly string[] = [],
  explicit?: FileRole,
): RoleAssignment {
  if (explicit)
    return {
      role: explicit,
      reason: "Explicit " + explicit + " role in tenet.toml",
      source: "explicit",
    };
  if (isLockfile(path))
    return { role: "generated", reason: "Package manager lockfile", source: "generated" };
  if (generated(path, text, gitattributes))
    return { role: "generated", reason: "Generated source marker or path", source: "generated" };
  const role = rules.find(([pattern]) => pattern.test(path))?.[1];
  if (role) return { role, reason: "Matched " + role + " path", source: "path" };
  if (path.endsWith(".rs") && rustTest(text))
    return { role: "test", reason: "Rust test attributes", source: "attribute" };
  return { role: "production", reason: "Production source", source: "default" };
}

export function detectLanguageManifests(files: readonly string[]) {
  const roots = {
    typescript: new Set<string>(),
    python: new Set<string>(),
    rust: new Set<string>(),
    go: new Set<string>(),
    bazel: new Set<string>(),
    opentofu: new Set<string>(),
  };
  for (const path of files) {
    const name = posix.basename(path);
    const root = posix.dirname(path);
    if (/^(?:package|tsconfig.*)\.json$/u.test(name)) roots.typescript.add(root);
    if (/^(?:pyproject\.toml|setup\.py|requirements.*\.txt)$/u.test(name)) roots.python.add(root);
    if (name === "Cargo.toml") roots.rust.add(root);
    if (/^(?:MODULE\.bazel(?:\.lock)?|BUILD(?:\.bazel)?)$/u.test(name)) roots.bazel.add(root);
    if (name.endsWith(".tf") || name === ".terraform.lock.hcl") roots.opentofu.add(root);
    if (name === "go.mod") roots.go.add(root);
  }
  return {
    typescript: [...roots.typescript].sort(),
    python: [...roots.python].sort(),
    rust: [...roots.rust].sort(),
    go: [...roots.go].sort(),
    bazel: [...roots.bazel].sort(),
    opentofu: [...roots.opentofu].sort(),
  };
}
