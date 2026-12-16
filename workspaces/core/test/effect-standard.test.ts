import { expect, test } from "bun:test";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { parseSync, Visitor } from "oxc-parser";
import manifest from "../package.json";

const ROOT = resolve(import.meta.dir, "../../..");
const CORE = "workspaces/core/";
const SRC = CORE + "src/";
const edges = new Map<string, string[]>([
  ["snapshot", []],
  ["graph", ["snapshot"]],
  ["contracts", ["snapshot", "graph"]],
  ["sandbox", ["snapshot"]],
  ["tools", ["snapshot", "graph", "contracts", "sandbox"]],
  ["check", ["snapshot", "graph", "contracts", "tools"]],
  ["review", ["snapshot", "graph", "contracts", "tools", "check"]],
  ["storage", ["snapshot", "check", "review"]],
  ["cli", ["snapshot", "graph", "contracts", "sandbox", "tools", "check", "review", "storage"]],
]);
const ADAPTER_SEAMS = new Set([
  CORE + "build.ts",
  SRC + "cli/program.ts",
  "workspaces/evals/src/main.ts",
  "workspaces/evals/src/runner/observer.ts",
  "workspaces/evals/src/runner/pi.ts",
  "workspaces/evals/src/runner/process.ts",
]);

function external(owner: string, spec: string) {
  const restricted = new Map([
    ["bun:sqlite", "storage"],
    ["oxc-parser", "graph"],
  ]);
  const expected = spec.startsWith("@earendil-works/") ? "review" : restricted.get(spec);
  if (expected && expected !== owner) return "adapter outside " + expected;
  if (
    spec.startsWith("node:") ||
    spec === "bun:sqlite" ||
    Object.keys(manifest.dependencies).some((pkg) => spec === pkg || spec.startsWith(pkg + "/"))
  )
    return;
  return "undeclared dependency";
}
function edge(file: string, spec: unknown) {
  if (typeof spec !== "string") return "unresolved dynamic import";
  const owner = file.slice(SRC.length).split("/")[0] ?? "";
  const prefix = manifest.name + "/";
  if (spec === manifest.name) return "no root barrel";
  const self = spec.startsWith(prefix);
  if (!self && !spec.startsWith(".") && !spec.startsWith("/")) return external(owner, spec);
  const target = self
    ? spec.slice(prefix.length) + "/index.ts"
    : relative(resolve(ROOT, SRC), resolve(ROOT, dirname(file), spec));
  if (target === owner + "/index.ts") return "self barrel";
  return internal(owner, target);
}
function internal(owner: string, target: string) {
  if (owner === "main.ts" && target === "../package.json") return;
  const dest = target.substring(0, target.indexOf("/"));
  if (!edges.has(dest)) return "undeclared module";
  if (owner !== dest) {
    const allowed = owner === "main.ts" ? ["cli"] : (edges.get(owner) ?? []);
    if (!allowed.includes(dest)) return "forbidden dependency";
    if (target !== dest + "/index.ts") return "private import";
  }
  if (!existsSync(resolve(ROOT, SRC, target))) return "unresolved import";
  return;
}

function runtime(file: string, obj: string, name: string, flag: (s: string) => void) {
  if (name === "forkDetach" || name === "forkDaemon") flag("detached work");
  if (
    obj === "Effect" &&
    /^run(Fork|Promise|Sync)/u.test(name) &&
    !file.startsWith(SRC + "review/") &&
    !ADAPTER_SEAMS.has(file)
  )
    flag("runtime outside adapter");
}
function strict(file: string, flag: (s: string) => void): ConstructorParameters<typeof Visitor>[0] {
  return {
    TSAnyKeyword: () => flag("any"),
    TSAsExpression(node) {
      const ann = node.typeAnnotation;
      if (
        ann.type === "TSTypeReference" &&
        ann.typeName.type === "Identifier" &&
        ann.typeName.name === "const"
      )
        return;
      flag("as");
    },
    TSTypeAssertion: () => flag("angle-as"),
    TSNonNullExpression: () => flag("non-null"),
    NewExpression(node) {
      if (node.callee.type === "Identifier" && node.callee.name === "Promise") flag("new Promise");
    },
    ThrowStatement() {
      if (!ADAPTER_SEAMS.has(file)) flag("throw");
    },
    TryStatement() {
      if (!ADAPTER_SEAMS.has(file)) flag("try");
    },
  };
}
function scan(file: string, src = readFileSync(resolve(ROOT, file), "utf8")) {
  const { program, errors } = parseSync(file, src);
  const violations: string[] = errors.map((e) => file + ": parse " + e.message);
  const core = file.startsWith(CORE);
  function flag(kind: string) {
    violations.push(file + ": " + kind);
  }
  const lines = (text: string) => text.split("\n").length;
  if (core && lines(src.replace(/\n$/u, "")) > 300) flag("file >300");
  function size(node: { start: number; end: number }) {
    if (core && lines(src.slice(node.start, node.end)) > 50)
      flag("function >50 at " + lines(src.slice(0, node.start)));
  }
  function link(value: unknown) {
    if (!file.startsWith(SRC)) return;
    const violation = edge(file, value);
    if (violation) flag(violation + " " + String(value));
  }
  new Visitor({
    FunctionDeclaration: size,
    FunctionExpression: size,
    ArrowFunctionExpression: size,
    MethodDefinition: size,
    ImportDeclaration: (n) => link(n.source.value),
    ExportAllDeclaration: (n) => link(n.source.value),
    ExportNamedDeclaration(n) {
      if (n.source) link(n.source.value);
    },
    TSImportType: (n) => link(n.source.value),
    TSExternalModuleReference: (n) => link(n.expression.value),
    ImportExpression: (n) => link(n.source.type === "Literal" ? n.source.value : null),
    CallExpression(n) {
      if (n.callee.type === "Identifier" && n.callee.name === "require") {
        const a = n.arguments[0];
        link(a?.type === "Literal" ? a.value : null);
      }
      if (!core || n.callee.type !== "MemberExpression" || n.callee.property.type !== "Identifier")
        return;
      const name = n.callee.property.name;
      const obj = n.callee.object;
      runtime(file, obj.type === "Identifier" ? obj.name : "", name, flag);
    },
    ...strict(file, flag),
  }).visit(program);
  return violations;
}

test("strict Effect 4.2.1, nine public barrels and the directed dependency graph", () => {
  expect(manifest.dependencies.effect).toBe("4.2.1");
  const modules = [...edges.keys()];
  expect(readdirSync(resolve(ROOT, SRC)).sort()).toEqual([...modules, "main.ts"].sort());
  expect<Record<string, string>>(manifest.exports).toEqual(
    Object.fromEntries(modules.map((m) => ["./" + m, "./src/" + m + "/index.ts"])),
  );
  const files = [...new Bun.Glob("workspaces/{core,evals,web}/src/**/*.ts").scanSync(ROOT)]
    .filter((f) => f !== "workspaces/web/src/playback.ts")
    .sort();
  for (const m of modules) expect(files).toContain(SRC + m + "/index.ts");
  expect(files).toContain(SRC + "main.ts");
  for (const workspace of ["web"])
    expect(files.some((f) => f.startsWith("workspaces/" + workspace + "/src/"))).toBeTrue();
  const web = [...new Bun.Glob("workspaces/web/content/**/*.ts").scanSync(ROOT)];
  const builds = [CORE + "build.ts", "workspaces/web/build.ts"];
  expect([...files, ...builds, ...web].flatMap((f) => scan(f))).toEqual([]);
});
test("type imports, reexports, dynamic cycles and retired paths obey the same boundaries", () => {
  const violations = (src: string) => scan(SRC + "review/x.ts", src).join("\n");
  expect(violations('import type { A } from "../check/types.ts"')).toContain("private import");
  expect(violations('type T = import("@tenet/core/check/types").T')).toContain("private import");
  expect(violations('import "./index.ts"')).toContain("self barrel");
  expect(violations('import("../storage/index.ts")')).toContain("forbidden dependency");
  expect(violations('export * from "../kernel/index.ts"')).toContain("undeclared module");
  expect(violations('require("../guide/index.ts")')).toContain("undeclared module");
  expect(violations("import(name)")).toContain("unresolved dynamic");
  expect(violations('export type { T } from "@tenet/core/check"')).toBe("");
});
test("inclusive post-format file, nested callback and method boundaries", () => {
  const inspect = (s: string) => scan(SRC + "snapshot/x.ts", s).join("\n");
  expect(inspect("//\n".repeat(300))).toBe("");
  expect(inspect("//\n".repeat(301))).toContain("file >300");
  const callback = (n: number) => "xs.map(() => {\n" + "//\n".repeat(n) + "})";
  expect(inspect(callback(48))).toBe("");
  expect(inspect(callback(49))).toContain("function >50");
  expect(inspect("class A { *f(){\n" + "\n".repeat(49) + "}}")).toContain("function >50");
  const bad = inspect("try { throw new Promise((x:any)=>x(y! as T)) } catch {}");
  for (const v of ["try", "throw", "new Promise", "any", "non-null", "as"])
    expect(bad).toContain(": " + v);
});
