import { Schema } from "effect";
import { Visitor, type Expression, type Program, type TSType } from "oxc-parser";
import { lookup } from "./cache.ts";
import { Span, Path } from "./decode.ts";
import { grouped, parseIssues } from "./issues.ts";
import type { Graph } from "./model.ts";
import type { ParseFile } from "./parse.ts";
import type { Source } from "./source.ts";
import { syntaxScopes } from "./scopes.ts";
import { functionShapes } from "./function-shapes.ts";
import { reference } from "./references.ts";
import { moduleUsage } from "./module-usage.ts";

const Parameter = Schema.Struct({
  ...Span.fields,
  name: Schema.NullOr(Schema.String),
  destructured: Schema.Boolean,
  optional: Schema.Boolean,
  hasDefault: Schema.Boolean,
  rest: Schema.Boolean,
  boolean: Schema.Boolean,
  literalUnion: Schema.Boolean,
  optionLike: Schema.Boolean,
});
const FunctionShape = Schema.Struct({
  ...Span.fields,
  name: Schema.String,
  owner: Schema.String,
  factory: Schema.Boolean,
  form: Schema.Literals([
    "declaration",
    "arrow",
    "function",
    "method",
    "constructor",
    "Effect.fn",
    "Effect.fnUntraced",
    "callback",
  ]),
  owned: Schema.Boolean,
  topLevel: Schema.Boolean,
  exported: Schema.Boolean,
  typed: Schema.Boolean,
  generator: Schema.Boolean,
  returnsEffect: Schema.Boolean,
  callback: Schema.Boolean,
  comparator: Schema.Boolean,
  override: Schema.Boolean,
  contextFirst: Schema.Boolean,
  binaryPrimitive: Schema.Boolean,
  parameterCount: Schema.Natural,
  parameters: Schema.Array(Parameter),
});
const Assertion = Schema.Struct({
  ...Span.fields,
  identity: Schema.String,
  validated: Schema.Boolean,
  kind: Schema.Literals(["as", "angle", "non-null"]),
});
const FailureTest = Schema.Struct({
  ...Span.fields,
  predicate: Schema.String,
  identity: Schema.String,
});
const ImportUsage = Schema.Struct({
  ...Span.fields,
  specifier: Schema.String,
  imported: Schema.String,
  local: Schema.String,
  typeOnly: Schema.Boolean,
  // An empty list means no direct reads. A bare namespace read consumes "*".
  names: Schema.Array(Schema.String),
});
const ExportUsage = Schema.Struct({
  ...Span.fields,
  name: Schema.String,
  local: Schema.String,
  specifier: Schema.NullOr(Schema.String),
  imported: Schema.NullOr(Schema.String),
  typeOnly: Schema.Boolean,
});
const Registry = Schema.Struct({
  ...Span.fields,
  name: Schema.String,
  // A dynamic list is unknown. Only a proven empty array establishes absence.
  rules: Schema.NullOr(Schema.Array(Schema.String)),
});
const ModuleUsage = Schema.Struct({
  imports: Schema.Array(ImportUsage),
  exports: Schema.Array(ExportUsage),
  registries: Schema.Array(Registry),
});
export const TypeScriptFacts = Schema.Struct({
  path: Path,
  functions: Schema.Array(FunctionShape),
  assertions: Schema.Array(Assertion),
  failureTests: Schema.Array(FailureTest),
  moduleUsage: ModuleUsage,
});
export type TypeScriptFacts = typeof TypeScriptFacts.Type;
export type Syntax = { program: Program; source: Source; scopes: ReturnType<typeof syntaxScopes> };

function constant(type: TSType) {
  return (
    type.type === "TSTypeReference" &&
    type.typeName.type === "Identifier" &&
    type.typeName.name === "const"
  );
}

function validated(expr: Expression, { scopes }: Syntax) {
  if (expr.type !== "CallExpression" || expr.arguments.length === 0) return false;
  const factory = expr.callee;
  if (factory.type !== "CallExpression" || !factory.arguments.length) return false;
  const binding = reference(factory.callee, scopes.at(factory))?.binding;
  if (!binding || binding.typeOnly) return false;
  if (binding.specifier === "effect") return /^Schema\.decode(?:Unknown)?Sync$/u.test(binding.name);
  return binding.specifier === "effect/Schema" && /^decode(?:Unknown)?Sync$/u.test(binding.name);
}

function assertions(syntax: Syntax) {
  const { source, program } = syntax;
  const results: (typeof Assertion.Type)[] = [];
  function add(
    node: { start: number; expression: Expression },
    kind: (typeof Assertion.Type)["kind"],
  ) {
    results.push({
      ...source.at(node.start),
      kind,
      identity: source.occurrence(node),
      validated: validated(node.expression, syntax),
    });
  }
  new Visitor({
    TSAsExpression(node) {
      if (!constant(node.typeAnnotation)) add(node, "as");
    },
    TSTypeAssertion(node) {
      add(node, "angle");
    },
    TSNonNullExpression(node) {
      add(node, "non-null");
    },
  }).visit(program);
  return results;
}

export function typescriptQuery(parse: ParseFile, imports: Graph["imports"]) {
  return lookup("typescriptFacts", Schema.NullOr(TypeScriptFacts), function* (path) {
    const parsed = yield* parse(path);
    const coverage = grouped(parseIssues(path, parsed.gaps));
    if (!parsed.value || !parsed.program) return { value: null, ...coverage };
    const { program, source, failureTests } = parsed;
    const syntax = { program, source, scopes: syntaxScopes(program) };
    const usage = yield* moduleUsage(syntax, parse, imports);
    const value = {
      path,
      functions: functionShapes(syntax),
      assertions: assertions(syntax),
      failureTests,
      moduleUsage: usage,
    };
    return { value, ...coverage };
  });
}
