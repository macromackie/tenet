import { expect, test } from "bun:test";
import { readFileSync, readdirSync, statSync } from "node:fs";
import { dirname, isAbsolute, relative, resolve } from "node:path";
import { parseSync, Visitor, type Expression } from "oxc-parser";
import manifest from "../package.json";

const workspaces = resolve(import.meta.dir, "../..");
function files(pattern: string) {
  return [...new Bun.Glob(pattern).scanSync({ cwd: workspaces, dot: true })].sort();
}

function literal(node: Expression | undefined) {
  if (node?.type === "Literal" && typeof node.value === "string") return node.value;
  if (node?.type === "TemplateLiteral" && !node.expressions.length)
    return node.quasis[0]?.value.cooked;
  return undefined;
}

function imports(file: string) {
  const source = readFileSync(resolve(workspaces, file), "utf8");
  const { program, errors } = parseSync(file, source);
  if (errors.length) throw new Error(file + ": " + errors.map((e) => e.message).join(", "));
  const links: { spec: string; typeOnly: boolean }[] = [];
  function add(spec: string | null | undefined, typeOnly = false) {
    if (!spec) throw new Error(file + " has a nonliteral module reference");
    links.push({ spec, typeOnly });
  }
  new Visitor({
    ImportDeclaration(n) {
      const types =
        n.specifiers.length > 0 &&
        n.specifiers.every((s) => s.type === "ImportSpecifier" && s.importKind === "type");
      add(n.source.value, n.importKind === "type" || types);
    },
    ExportNamedDeclaration(n) {
      if (!n.source) return;
      const types = n.specifiers.length > 0 && n.specifiers.every((s) => s.exportKind === "type");
      add(n.source.value, n.exportKind === "type" || types);
    },
    ExportAllDeclaration: (n) => add(n.source.value, n.exportKind === "type"),
    TSImportType: (n) => add(n.source.value, true),
    TSImportEqualsDeclaration(n) {
      if (n.moduleReference.type === "TSExternalModuleReference")
        add(n.moduleReference.expression.value, n.importKind === "type");
    },
    ImportExpression: (n) => add(literal(n.source)),
    CallExpression(n) {
      if (n.callee.type === "Identifier" && n.callee.name === "require") {
        const arg = n.arguments[0];
        add(arg?.type === "SpreadElement" ? undefined : literal(arg));
      }
    },
  }).visit(program);
  return links;
}

const source = files("core/src/**/*.ts");
const modules = new Map([...source, "core/build.ts"].map((file) => [file, imports(file)]));

function target(file: string, spec: string) {
  const path = Bun.resolveSync(spec, resolve(workspaces, dirname(file)));
  return relative(workspaces, path.replace(/\?.*$/u, ""));
}

test("every core source is reachable from a product entry", () => {
  const reached = new Set([
    "core/src/main.ts",
    "core/src/index.ts",
    "core/src/review/codemode-worker.ts",
  ]);
  for (const file of reached) {
    for (const { spec } of modules.get(file) ?? []) {
      if (!isAbsolute(spec) && !spec.startsWith(".") && !spec.startsWith(manifest.name + "/"))
        continue;
      reached.add(target(file, spec));
    }
  }
  expect(source.filter((file) => !reached.has(file))).toEqual([]);
});

test("test files never register another test file by importing it", () => {
  const violations: string[] = [];
  for (const file of files("{core,evals,web}/test/**/*.test.ts")) {
    for (const { spec } of imports(file)) {
      const path = target(file, spec);
      if (path.endsWith(".test.ts")) violations.push(file + " → " + path);
    }
  }
  expect(violations).toEqual([]);
});

const repo = resolve(import.meta.dir, "../../..");
const forbidden = [
  "--mechanical",
  "TENET_ALLOW_REVIEW",
  "eval-offline",
  "offline-dev",
  "inputs.live",
  "--mode offline",
  "sk-or-test-",
  "TENET_MAX_TOKENS=0",
  'TENET_MAX_TOKENS: "0"',
  "TENET_MAX_USD=0",
  'TENET_MAX_USD: "0"',
];
const ignored = new Set(["node_modules", "bin", "dist", ".astro", ".next", ".tenet", ".git"]);
const binaryExt = /\.(png|jpe?g|gif|webp|ico|wasm|sqlite|pdf|woff2?|gz|zip|tar)$/iu;

function* guardedFiles(dir?: string): Generator<string> {
  if (!dir) {
    for (const root of ["workspaces", "scripts", "mise-tasks", ".github/workflows"])
      yield* guardedFiles(root);
    return;
  }
  for (const entry of readdirSync(resolve(repo, dir), { withFileTypes: true })) {
    const file = dir + "/" + entry.name;
    if (entry.isDirectory()) {
      if (!ignored.has(entry.name) && file !== "workspaces/evals/results")
        yield* guardedFiles(file);
    } else if (
      entry.isFile() &&
      file !== "workspaces/core/test/hygiene.test.ts" &&
      !binaryExt.test(file)
    )
      yield file;
  }
}

test("repository contains no retired offline modes or zero-budget backdoors", () => {
  const violations: string[] = [];
  for (const file of guardedFiles()) {
    const text = readFileSync(resolve(repo, file), "utf8");
    for (const name of forbidden)
      if (text.includes(name)) violations.push(file + " contains " + name);
  }
  expect(violations).toEqual([]);
});

test("core runtime dependencies have a value import in source or the build", () => {
  const unused = new Set(Object.keys(manifest.dependencies));
  for (const links of modules.values()) {
    for (const { spec, typeOnly } of links) {
      if (typeOnly) continue;
      for (const name of unused)
        if (spec === name || spec.startsWith(name + "/")) unused.delete(name);
    }
  }
  expect([...unused]).toEqual([]);
});

test("each embedded review skill fits in 2,048 bytes", () => {
  const skills = files("core/src/review/skills/*.md");
  expect(skills.length).toBeGreaterThan(0);
  for (const file of skills)
    expect(statSync(resolve(workspaces, file)).size, file).toBeLessThanOrEqual(2048);
});
