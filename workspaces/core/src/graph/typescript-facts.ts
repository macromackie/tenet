import { Effect, Schema } from "effect";
import { Visitor, type Expression, type Program, type TSType } from "oxc-parser";
import { lookup } from "./cache.ts";
import { Span, Path, FailureTest, FailureDispatch } from "./decode.ts";
import { grouped, parseIssues } from "./issues.ts";
import type { Graph } from "./model.ts";
import type { ParseFile } from "./parse.ts";
import type { Source } from "./source.ts";
import { syntaxScopes } from "./scopes.ts";
import { functionShapes } from "./function-shapes.ts";
import { propertyName, reference } from "./references.ts";
import { moduleUsage } from "./module-usage.ts";
import { FailureFlow, FailureModule } from "./failure-flow.ts";
import { decisions, failureType, predicates } from "./failure-tests.ts";
import type { ReadError } from "./errors.ts";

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
  failureDispatches: Schema.Array(FailureDispatch),
  failureGaps: Schema.Array(Schema.String),
  failureInputs: Schema.Array(Path),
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
  const summaries = new Map<string, Usage>();
  const summarize = Effect.fnUntraced(function* (syntax: Syntax) {
    const { path } = syntax.source;
    const known = summaries.get(path);
    if (known) return known;
    const usage = yield* moduleUsage(syntax, parse, imports);
    return summaries.getOrInsert(path, usage);
  });
  return lookup("typescriptFacts", Schema.NullOr(TypeScriptFacts), function* (path) {
    const parsed = yield* parse(path);
    const coverage = grouped(parseIssues(path, parsed.gaps));
    if (!parsed.value || !parsed.program) return { value: null, ...coverage };
    const { program, source, failureTests } = parsed;
    const syntax = { program, source, scopes: syntaxScopes(program) };
    const usage = yield* summarize(syntax);
    const value = {
      path,
      functions: functionShapes(syntax),
      assertions: assertions(syntax),
      failureTests,
      ...(yield* dispatches(syntax, usage, parse, imports, summarize)),
      moduleUsage: usage,
    };
    return { value, ...coverage };
  });
}

function scan(module: FailureModule) {
  const exit = () => module.stack.pop();
  new Visitor({
    ...module.retry,
    ...decisions((expr, switchTest) => module.test(expr, switchTest)),
    ...predicates((expr, node, kind) => module.compare(expr, node, kind)),
    FunctionDeclaration: (fn) => module.enter(fn),
    FunctionExpression: (fn) => module.enter(fn),
    ArrowFunctionExpression: (fn) => module.enter(fn),
    "FunctionDeclaration:exit": exit,
    "FunctionExpression:exit": exit,
    "ArrowFunctionExpression:exit": exit,
    ReturnStatement: (node) => {
      if (node.argument) module.returned(node.argument);
    },
    CallExpression: (node) => module.call(node),
    CatchClause: (node) => {
      if (node.param) module.bind(node.param, node, true);
    },
    MemberExpression: (node) => {
      const name = propertyName(node);
      if (name === "message" || name === "reason")
        module.field(module.slot(node.object), node, module.step(node, name));
    },
    VariableDeclaration: (node) => {
      for (const decl of node.declarations) {
        const type = decl.id.typeAnnotation?.typeAnnotation;
        if (type && failureType(type)) module.bind(decl.id, decl, true);
        else if (node.kind === "const" && decl.init)
          module.bind(decl.id, module.slot(decl.init), false);
      }
    },
  }).visit(module.syntax.program);
}

type Usage = TypeScriptFacts["moduleUsage"];
type Module = { body: FailureModule; exports: Usage["exports"] };

const dispatches = Effect.fnUntraced(function* (
  syntax: Syntax,
  usage: Usage,
  parse: ParseFile,
  imports: Graph["imports"],
  summarize: (syntax: Syntax) => Effect.Effect<Usage, ReadError>,
) {
  const flow = new FailureFlow();
  const modules = new Map<string, Module>();
  const inputs = new Set([syntax.source.path]);
  function add(syntax: Syntax, usage: Usage, seed: boolean) {
    const body = new FailureModule(flow, syntax, seed);
    const entry = { body, exports: usage.exports };
    modules.set(syntax.source.path, entry);
    scan(body);
    return entry;
  }
  add(syntax, usage, true);
  const load = Effect.fnUntraced(function* (path: string) {
    inputs.add(path);
    const known = modules.get(path);
    if (known) return known;
    const parsed = yield* parse(path);
    if (!parsed.value || !parsed.program || parsed.gaps.length) return;
    const { source, program } = parsed;
    const remote = { source, program, scopes: syntaxScopes(program) };
    return add(remote, yield* summarize(remote), false);
  });
  flow.drain();
  for (const request of flow.imports) {
    const target = yield* resolveHelper(request, imports, load);
    request.link(target);
    flow.drain();
  }
  return {
    failureDispatches: [...flow.dispatches.values()],
    failureGaps: [...flow.gaps],
    failureInputs: [...inputs].sort(),
  };
});

const resolveHelper = Effect.fnUntraced(function* (
  request: FailureFlow["imports"][number],
  imports: Graph["imports"],
  load: (path: string) => Effect.Effect<Module | undefined, ReadError>,
) {
  let {
    specifier,
    name,
    at: { path },
  } = request;
  const seen = new Set<string>();
  while (true) {
    const edge = (yield* imports(path)).value.find((e) => e.specifier === specifier && !e.typeOnly);
    if (!edge?.to) return;
    path = edge.to;
    const id = JSON.stringify([path, name]);
    if (seen.has(id)) return;
    seen.add(id);
    const module = yield* load(path);
    if (!module) return;
    const entries = module.exports.filter((e) => !e.typeOnly && e.name === name);
    const entry = entries[0];
    if (!entry || entries.length !== 1) return;
    if (!entry.specifier) return module.body.exported(entry.local);
    if (!entry.imported) return;
    name = entry.imported;
    specifier = entry.specifier;
  }
});
