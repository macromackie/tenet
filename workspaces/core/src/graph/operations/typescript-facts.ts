import { Effect, Schema } from "effect";
import { Visitor, type TSType } from "oxc-parser";
import { lookup } from "../resolution/parse-cache.ts";
import {
  TypeScriptFacts,
  ModuleUsage,
  Local,
  Links,
  Assertion,
} from "../syntax/typescript-schema.ts";
import { grouped, parseIssues, type ReadError } from "../syntax/errors.ts";
import type { FileQueries } from "../resolution/file-queries.ts";
import type { ParseFile } from "../resolution/parser.ts";
import { syntaxScopes, type ScopedProgram } from "../syntax/scope-visitor.ts";
import { functionShapes } from "./function-shapes.ts";
import { propertyName, reference } from "../syntax/expression-references.ts";
import { declarations, localUsage } from "./module-usage.ts";
import { moduleRegistries } from "./rule-registries.ts";
import { FailureFlow } from "./failure-flow.ts";
import { FailureModule } from "./failure-module.ts";
import { decisions, failureType, predicates } from "../syntax/failure-predicates.ts";

function constant(type: TSType) {
  return (
    type.type === "TSTypeReference" &&
    type.typeName.type === "Identifier" &&
    type.typeName.name === "const"
  );
}

function validated(expr: import("oxc-parser").Expression, { scopes }: ScopedProgram) {
  if (expr.type !== "CallExpression" || expr.arguments.length === 0) return false;
  const factory = expr.callee;
  if (factory.type !== "CallExpression" || !factory.arguments.length) return false;
  const binding = reference(factory.callee, scopes.at(factory))?.binding;
  if (!binding || binding.typeOnly) return false;
  if (binding.specifier === "effect") return /^Schema\.decode(?:Unknown)?Sync$/u.test(binding.name);
  return binding.specifier === "effect/Schema" && /^decode(?:Unknown)?Sync$/u.test(binding.name);
}

function declarationsOf(syntax: ScopedProgram) {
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

export function typescriptQueries(parse: ParseFile, imports: FileQueries["imports"]) {
  const moduleUsage = lookup(
    "moduleUsage",
    Schema.NullOr(ModuleUsage),
    function* (path) {
      const { value, gaps } = yield* parse.moduleSyntax(path);
      const coverage = grouped(parseIssues({ path, gaps }));
      if (!value) return { value: null, ...coverage };
      const usage = localUsage({ ...value, scopes: syntaxScopes(value.program) });
      return { value: usage, ...coverage };
    },
    parse.local,
  );
  const links = Effect.fnUntraced(function* (syntax: ScopedProgram) {
    const registries = yield* moduleRegistries(syntax, parse, imports);
    const failures = yield* dispatches(syntax, parse, imports);
    return { ...failures, registries };
  });
  const typescriptFacts = lookup(
    "typescriptFacts",
    Schema.NullOr(TypeScriptFacts),
    function* (path) {
      const load = yield* Effect.cached(loadModule(parse, path));
      const compute = localFacts(load, links);
      const result = yield* (
        parse.local?.("typescriptLocal", path, Declarations, compute) ?? compute
      );
      const coverage = grouped(parseIssues({ path, gaps: result.gaps }));
      if (!result.value) return { value: null, ...coverage };
      const { isolated, ...local } = result.value;
      const resolve = Effect.flatMap(load, ({ syntax }) =>
        syntax ? links(syntax) : Effect.succeed(null),
      );
      const linked =
        isolated ?? (yield* parse.linked?.("typescriptLinks", path, Linked, resolve) ?? resolve);
      const usage = (yield* moduleUsage(path)).value;
      if (!linked || !usage) return { value: null, ...coverage };
      const { registries, ...failures } = linked;
      const value = { ...local, ...failures, moduleUsage: { ...usage, registries } };
      return { value, ...coverage };
    },
  );
  return { moduleUsage, typescriptFacts };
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
  links: (syntax: ScopedProgram) => Effect.Effect<typeof Links.Type, ReadError>,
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

type Module = { body: FailureModule; exports: ModuleUsage["exports"] };

const dispatches = Effect.fnUntraced(function* (
  syntax: ScopedProgram,
  parse: ParseFile,
  imports: FileQueries["imports"],
) {
  const flow = new FailureFlow();
  const modules = new Map<string, Module>();
  const inputs = new Set([syntax.source.path]);
  function add(syntax: ScopedProgram, seed: boolean) {
    const body = new FailureModule(flow, syntax, seed);
    const entry = { body, exports: declarations(syntax.program, syntax.source).exports };
    modules.set(syntax.source.path, entry);
    scan(body);
    return entry;
  }
  add(syntax, true);
  const load = Effect.fnUntraced(function* (path: string) {
    inputs.add(path);
    const known = modules.get(path);
    if (known) return known;
    const parsed = yield* parse(path);
    if (!parsed.value || !parsed.program || parsed.gaps.length) return;
    const { source, program } = parsed;
    const remote = { source, program, scopes: syntaxScopes(program) };
    return add(remote, false);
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
  imports: FileQueries["imports"],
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
