import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { Visitor, type Expression, type Program, type ObjectExpression } from "oxc-parser";
import { metadata } from "../resolution/node-manifest.ts";
import { matches, type Command } from "./shell-commands.ts";
import { type Span, Span as Location } from "../syntax/file-schema.ts";
import { freshScopes } from "../syntax/scope-visitor.ts";

type Scopes = ReturnType<typeof freshScopes>;
const runners = /^(?:bun:test|vitest|@jest\/globals|node:test|mocha|@playwright\/test)$/u;
const asserts = /^(?:node:)?assert(?:\/strict)?$/u;

export function binding(node: Expression, scopes: Scopes): string | null {
  if (node.type === "MemberExpression") {
    const owner = binding(node.object, scopes);
    if (owner === null) return null;
    if (!node.computed && node.property.type === "Identifier")
      return owner + "." + node.property.name;
    return null;
  }
  if (node.type !== "Identifier") return null;
  return identifier(node, scopes);
}
function identifier(node: Extract<Expression, { type: "Identifier" }>, scopes: Scopes) {
  const ref = scopes.at(node).lookup(node.name);
  if (ref === undefined) return node.name;
  if (ref?.local === true) return ref.callable ? null : ref.name;
  if (!ref?.specifier || ref.typeOnly) return null;
  if (asserts.test(ref.specifier)) return assertionName(ref.name);
  if (!runners.test(ref.specifier)) return null;
  return imported(ref.name, ref.specifier);
}

function imported(name: string, specifier: string) {
  if (name !== "default") return name === "*" ? "" : name;
  return specifier === "node:test" ? "test" : null;
}
function assertionName(name: string) {
  return ["default", "*"].includes(name) ? "assert" : "assert." + name;
}

export function runnerBindings(program: Program) {
  // Runner aliases are local to this query. Shared syntax scopes stay read-only.
  const scopes = freshScopes(program);
  new Visitor({
    VariableDeclaration(node) {
      if (node.kind !== "const") return;
      for (const item of node.declarations) {
        if (item.id.type !== "Identifier" || !item.init) continue;
        const name = binding(item.init, scopes);
        if (!name || !/^(?:test|it|describe|expect|xit|xdescribe)(?:\.(?:skip|only))?$/u.test(name))
          continue;
        scopes.at(item).names.set(item.id.name, { name, specifier: null, local: true });
      }
    },
  }).visit(program);
  return scopes;
}

export const discovered = /(?:^|\/)(?:__tests__\/.*|[^/]+[._-](?:test|spec))\.[cm]?[jt]sx?$/u;
export const runnerConfig =
  /(?:^|\/)(?:(?:vitest|jest|playwright)\.config\.[cm]?[jt]s|bunfig\.toml|package\.json)$/u;
const patterns = Schema.Array(Schema.String);
const Strings = Schema.mutable(patterns);
export const Selection = Schema.Struct({
  at: Location,
  cwd: Schema.String,
  include: Strings,
  exclude: Strings,
  retry: Schema.Finite,
  focus: Schema.Boolean,
  gaps: Strings,
});
export type Selection = {
  -readonly [K in keyof typeof Selection.Type]: (typeof Selection.Type)[K];
};
function selection(at: Span, cwd: string): Selection {
  return { at, cwd, include: [], exclude: [], retry: 0, focus: false, gaps: [] };
}

const packageConfig = Schema.Struct({
  jest: Schema.optionalKey(
    Schema.Struct({
      testMatch: Schema.optionalKey(patterns),
      testPathIgnorePatterns: Schema.optionalKey(patterns),
    }),
  ),
});
const bunConfig = Schema.Struct({
  test: Schema.optionalKey(
    Schema.Struct({
      root: Schema.optionalKey(Schema.String),
      pathIgnorePatterns: Schema.optionalKey(patterns),
    }),
  ),
});

export const configured = Effect.fnUntraced(function* (path: string, text: string) {
  const spec = selection({ path, line: 1, column: 1 }, posix.dirname(path));
  if (path.endsWith("package.json")) {
    const { jest } = yield* metadata(path, text, packageConfig);
    spec.include.push(...(jest?.testMatch ?? []));
    spec.exclude.push(...(jest?.testPathIgnorePatterns ?? []));
  } else {
    const { test } = yield* metadata(path, text, bunConfig);
    if (test?.root) spec.include.push(test.root);
    spec.exclude.push(...(test?.pathIgnorePatterns ?? []));
  }
  return spec;
});

function settings(program: Program) {
  for (const item of program.body) {
    if (item.type === "ExportDefaultDeclaration" && item.declaration.type === "ObjectExpression")
      return item.declaration;
    if (item.type === "ExportDefaultDeclaration" && item.declaration.type === "CallExpression")
      return item.declaration.arguments[0];
    if (item.type === "ExpressionStatement" && item.expression.type === "AssignmentExpression")
      return item.expression.right;
  }
  return;
}

function pattern(spec: Selection, name: string, expr: Expression) {
  if (
    !/^(?:include|exclude|testMatch|testIgnore|testPathIgnorePatterns|testDir|retry|retries)$/u.test(
      name,
    )
  )
    return;
  const values = expr.type === "ArrayExpression" ? expr.elements : [expr];
  for (const value of values) {
    if (value?.type !== "Literal") {
      spec.gaps.push(spec.at.path + ": dynamic " + name);
      continue;
    }
    if (typeof value.value === "number") spec.retry = value.value;
    if (typeof value.value !== "string") continue;
    const target = /exclude|Ignore/u.test(name) ? spec.exclude : spec.include;
    target.push(value.value);
  }
}

function collect(spec: Selection, object: ObjectExpression, nested = false) {
  for (const item of object.properties) {
    if (item.type !== "Property" || item.key.type !== "Identifier") {
      spec.gaps.push(spec.at.path + ": unresolved test settings");
      continue;
    }
    if (item.key.name === "test" && item.value.type === "ObjectExpression")
      collect(spec, item.value, true);
    else if (nested || !spec.at.path.includes("vitest")) pattern(spec, item.key.name, item.value);
  }
}

export function selectors(path: string, program: Program) {
  const spec = selection({ path, line: 1, column: 1 }, posix.dirname(path));
  const object = settings(program);
  if (object?.type === "ObjectExpression") collect(spec, object);
  else spec.gaps.push(path + ": dynamic test configuration");
  return spec;
}

const runner = /^(?:bun test|(?:npx )?(?:jest|vitest|mocha)|playwright test|node --test)(?: |$)/u;
const takesValue =
  /^(?:--timeout|--config|--workers|--max-concurrency|--reporter|--preload|--shard|--bail)$/u;
function option(spec: Selection, flag: string, value: string) {
  if (/^(?:--only|--test-only|--test-name-pattern|--testNamePattern|-t|--grep|-g)$/u.test(flag))
    spec.focus = true;
  else if (/^(?:--exclude|--ignore|--testPathIgnorePatterns)$/u.test(flag))
    spec.exclude.push(value);
  else if (/^--retr(?:y|ies)$/u.test(flag)) spec.retry = Number(value);
  else if (!takesValue.test(flag)) return false;
  return !/^(?:--only|--test-only)$/u.test(flag);
}

export function testRun(cmd: Command) {
  const args = cmd.argv.join(" ");
  const match = runner.exec(args);
  if (!match) return;
  const spec = selection(cmd.at, cmd.cwd);
  parseArgs(cmd, spec, match[0].trim().split(" ").length);
  if ([...spec.include, ...spec.exclude].some((s) => s.includes("$")))
    spec.gaps.push(cmd.at.path + ": dynamic test selection");
  return { ...spec, suppressed: cmd.suppressed };
}
function parseArgs(cmd: Command, spec: Selection, start: number) {
  for (let i = start; i < cmd.argv.length; i++) {
    const value = cmd.argv[i] ?? "";
    if (value.startsWith("-")) {
      const [flag = "", param] = value.split("=");
      if (option(spec, flag, param ?? cmd.argv[i + 1] ?? "") && param === undefined) i++;
    } else if (value !== "run") spec.include.push(value);
  }
}

export function includes(spec: Selection, path: string) {
  if (!matches(path, spec.cwd, ".")) return false;
  const match = (pattern: string) =>
    matches(path, spec.cwd, pattern.replace(/^<rootDir>\//u, "").replace(/\/$/u, ""));
  if (spec.exclude.some(match)) return false;
  return !spec.include.length || spec.include.some(match);
}
