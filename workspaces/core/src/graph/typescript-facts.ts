import { Effect, Schema } from "effect";
import { Visitor, type Program, type TSType } from "oxc-parser";
import { lookup } from "./cache.ts";
import { TypeScriptFacts, Local, Links, Assertion } from "./typescript-schema.ts";
import { grouped, parseIssues } from "./errors.ts";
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

export type Syntax = { program: Program; source: Source; scopes: ReturnType<typeof syntaxScopes> };

function constant(type: TSType) {
  return (
    type.type === "TSTypeReference" &&
    type.typeName.type === "Identifier" &&
    type.typeName.name === "const"
  );
}

function validated(expr: import("oxc-parser").Expression, { scopes }: Syntax) {
  if (expr.type !== "CallExpression" || expr.arguments.length === 0) return false;
  const factory = expr.callee;
  if (factory.type !== "CallExpression" || !factory.arguments.length) return false;
  const binding = reference(factory.callee, scopes.at(factory))?.binding;
  if (!binding || binding.typeOnly) return false;
  if (binding.specifier === "effect") return /^Schema\.decode(?:Unknown)?Sync$/u.test(binding.name);
  return binding.specifier === "effect/Schema" && /^decode(?:Unknown)?Sync$/u.test(binding.name);
}

function declarationsOf(syntax: Syntax) {
  const shapes = functionShapes(syntax);
  const { source, program } = syntax;
  const results: (typeof Assertion.Type)[] = [];
  function add(
    node:
      | import("oxc-parser").TSAsExpression
      | import("oxc-parser").TSTypeAssertion
      | import("oxc-parser").TSNonNullExpression,
  ) {
    const kind =
      node.type === "TSAsExpression"
        ? "as"
        : node.type === "TSTypeAssertion"
          ? "angle"
          : "non-null";
    results.push({
      ...source.at(node.start),
      kind,
      identity: source.occurrence(node),
      validated: validated(node.expression, syntax),
    });
  }
  new Visitor({
    ...shapes.visitor,
    TSAsExpression(node) {
      if (!constant(node.typeAnnotation)) add(node);
    },
    TSTypeAssertion(node) {
      add(node);
    },
    TSNonNullExpression(node) {
      add(node);
    },
  }).visit(program);
  return { functions: shapes.collect(), assertions: results };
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
  const links = Effect.fnUntraced(function* (syntax: Syntax) {
    const usage = yield* summarize(syntax);
    const failures = yield* dispatches(syntax, usage, parse, imports, summarize);
    return { ...failures, moduleUsage: usage };
  });
  return lookup("typescriptFacts", Schema.NullOr(TypeScriptFacts), function* (path) {
    const load = yield* Effect.cached(loadModule(parse, path));
    const compute = localFacts(load, links);
    const result = yield* parse.local?.("typescriptLocal", path, Declarations, compute) ?? compute;
    const coverage = grouped(parseIssues({ path, gaps: result.gaps }));
    if (!result.value) return { value: null, ...coverage };
    const { isolated, ...declarations } = result.value;
    if (isolated) return { value: { ...declarations, ...isolated }, ...coverage };
    const resolve = Effect.flatMap(load, ({ syntax }) =>
      syntax ? links(syntax) : Effect.succeed(null),
    );
    const linked = yield* parse.linked?.("typescriptLinks", path, Linked, resolve) ?? resolve;
    return { value: linked && { ...declarations, ...linked }, ...coverage };
  });
}

const Declarations = Schema.Struct({
  value: Schema.NullOr(Local),
  gaps: Schema.Array(Schema.String),
});
const Linked = Schema.NullOr(Links);

const loadModule = Effect.fnUntraced(function* (parse: ParseFile, path: string) {
  const parsed = yield* parse(path);
  if (!parsed.value || !parsed.program) return { syntax: null, gaps: parsed.gaps };
  const { program, source, failureTests, gaps } = parsed;
  const syntax = { program, source, scopes: syntaxScopes(program) };
  return { syntax, failureTests, gaps, imports: parsed.value.imports };
});

const localFacts = Effect.fnUntraced(function* (
  load: ReturnType<typeof loadModule>,
  links: (syntax: Syntax) => Effect.Effect<typeof Links.Type, ReadError>,
) {
  const { syntax, gaps, failureTests, imports } = yield* load;
  if (!syntax) return { value: null, gaps };
  // With no import sites neither registry traversal nor failure flow can reach another file.
  const isolated = imports.length ? null : yield* links(syntax);
  const value = {
    path: syntax.source.path,
    ...declarationsOf(syntax),
    failureTests,
    isolated,
  };
  return { value, gaps };
});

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
