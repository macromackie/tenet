import type * as Oxc from "oxc-parser";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type { TypeScriptFacts } from "../syntax/typescript-schema.ts";
import type { Scope } from "../syntax/scopes.ts";
import { visibility, keyName } from "../syntax/ts-declarations.ts";
import { reference, propertyName } from "../syntax/expression-references.ts";
import { parameter, context } from "../syntax/parameter-shapes.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";

type Shape = TypeScriptFacts["functions"][number];
type Implementation = Oxc.Function | Oxc.ArrowFunctionExpression;
export function callable(expr: Oxc.Expression): expr is Implementation {
  return (
    expr.type === "FunctionDeclaration" ||
    expr.type === "FunctionExpression" ||
    expr.type === "ArrowFunctionExpression"
  );
}

type Site = {
  name: string;
  form: Shape["form"];
  topLevel?: boolean;
  exported?: boolean;
  typed?: boolean;
  override?: boolean;
  comparator?: boolean;
  external?: boolean;
};

function returned(node: Implementation) {
  if (node.body?.type === "BlockStatement" && node.body.body.length !== 1) return;
  return lastReturn(node) ?? undefined;
}

function binary(expr: Oxc.Expression | undefined, params: Shape["parameters"]) {
  if (params.length !== 2 || expr?.type !== "BinaryExpression") return false;
  const { left, right } = expr;
  if (left.type !== "Identifier" || right.type !== "Identifier" || left.name === right.name)
    return false;
  return params.every((p) => p.name === left.name || p.name === right.name);
}

export function effectName(expr: Oxc.Expression, scope: Scope) {
  const binding = reference(expr, scope)?.binding;
  if (!binding || binding.typeOnly) return;
  if (binding.specifier === "effect/Effect") return binding.name;
  if (binding.specifier === "effect" && binding.name.startsWith("Effect."))
    return binding.name.slice(7);
  return;
}

function effectType(type: Oxc.TSType | undefined, scope: Scope) {
  if (type?.type !== "TSTypeReference") return false;
  const id = type.typeName;
  if (id.type === "Identifier") {
    const binding = scope.lookup(id.name);
    return binding?.specifier === "effect/Effect" && binding.name === "Effect";
  }
  if (id.type !== "TSQualifiedName" || id.left.type !== "Identifier" || id.right.name !== "Effect")
    return false;
  return effectNamespace(scope, id.left.name);
}

function effectNamespace(scope: Scope, name: string) {
  const binding = scope.lookup(name);
  return (
    binding?.specifier === "effect/Effect" ||
    (binding?.name === "Effect" && binding.specifier === "effect")
  );
}

function lastReturn(fn: Implementation) {
  if (fn.body?.type !== "BlockStatement") return fn.body;
  const last = fn.body.body.at(-1);
  return last?.type === "ReturnStatement" ? last.argument : undefined;
}
function returnsEffect(fn: Implementation, scope: Scope) {
  const expr = lastReturn(fn);
  if (effectType(fn.returnType?.typeAnnotation, scope)) return true;
  return (
    expr?.type === "CallExpression" &&
    /^(?:succeed|fail|sync|async|gen|try|tryPromise|promise|suspend|die|flatMap|map|all|forEach)$/u.test(
      effectName(expr.callee, scope) ?? "",
    )
  );
}

function shape(syntax: ScopedProgram, node: Implementation, site: Site): Shape {
  const scope = syntax.scopes.at(node);
  const params = node.params.filter((p) => p.type !== "Identifier" || p.name !== "this");
  const parameters = params.map((p) => parameter({ param: p, scope, syntax }));
  const result = returned(node);
  const callback = site.form === "callback";
  return {
    ...syntax.source.at(node.start),
    name: site.name,
    owner: syntax.source.ownerKey(node.start),
    factory: result?.type === "ArrowFunctionExpression" || result?.type === "FunctionExpression",
    form: site.form,
    owned: !callback && (!site.external || site.form.startsWith("Effect.")),
    topLevel: !!site.topLevel,
    exported: !!site.exported,
    typed: !!site.typed,
    override: !!site.override,
    callback,
    comparator: !!site.comparator,
    generator: node.generator,
    parameterCount: parameters.length,
    parameters,
    contextFirst: params.length === 2 && context(params[0]),
    binaryPrimitive: binary(result, parameters),
    returnsEffect: returnsEffect(node, scope),
  };
}

function selfOption(arg: Oxc.Expression) {
  if (arg.type !== "ObjectExpression" || arg.properties.length !== 1) return false;
  const [field] = arg.properties;
  return (
    field?.type === "Property" &&
    !field.computed &&
    keyName(field.key) === "self" &&
    field.value.type === "ThisExpression"
  );
}

function boundGenerator(call: Oxc.CallExpression) {
  if (call.arguments.length !== 1 || call.arguments[0]?.type !== "ThisExpression") return;
  const { callee } = call;
  if (callee.type !== "MemberExpression" || propertyName(callee) !== "bind") return;
  const fn = unwrap(callee.object);
  return fn.type === "FunctionExpression" && fn.generator ? fn : undefined;
}

function operation([first, second]: Oxc.CallExpression["arguments"]) {
  if (!first || first.type === "SpreadElement") return;
  const value = unwrap(first);
  if (value.type === "CallExpression") return boundGenerator(value);
  if (!selfOption(value)) return value;
  if (!second || second.type === "SpreadElement") return;
  const fn = unwrap(second);
  return fn.type === "FunctionExpression" && fn.generator ? fn : undefined;
}

export function effectBody(call: Oxc.CallExpression, scope: Scope) {
  const callee = unwrap(call.callee);
  const name = effectName(callee.type === "CallExpression" ? callee.callee : callee, scope);
  if (name !== "fn" && name !== "fnUntraced" && name !== "gen") return;
  const last = call.arguments.at(-1);
  const body =
    name === "gen" && last && last.type !== "SpreadElement"
      ? unwrap(last)
      : operation(call.arguments);
  if (body && callable(body)) return { body, name };
  return;
}

type Sites = Map<Implementation, Site>;
function assign(sites: Sites, expr: Oxc.Expression, scope: Scope, site: Omit<Site, "form">) {
  const value = unwrap(expr);
  if (callable(value)) {
    sites.set(value, { ...site, form: value.type === "FunctionExpression" ? "function" : "arrow" });
  } else if (value.type === "CallExpression") {
    const effect = effectBody(value, scope);
    if (!effect || effect.name === "gen") return;
    const form = effect.name === "fn" ? "Effect.fn" : "Effect.fnUntraced";
    sites.set(effect.body, { ...site, form });
  }
}

function externalType(scope: Scope, name: string) {
  const specifier = scope.lookup(name)?.specifier;
  return !!specifier && !specifier.startsWith(".") && !specifier.startsWith("/");
}
function variables(syntax: ScopedProgram, sites: Sites, visible: ReturnType<typeof visibility>) {
  return (node: Oxc.VariableDeclaration) => {
    for (const item of node.declarations) {
      if (!item.init || item.id.type !== "Identifier") continue;
      const { name, typeAnnotation } = item.id;
      const scope = syntax.scopes.at(item);
      const type = typeAnnotation?.typeAnnotation;
      const external =
        type?.type === "TSTypeReference" &&
        type.typeName.type === "Identifier" &&
        externalType(scope, type.typeName.name);
      assign(sites, item.init, scope, {
        name,
        typed: !!type,
        external,
        topLevel: visible.top.has(node.start),
        exported: visible.exported({ start: node.start, name }),
      });
    }
  };
}

type Comparators = Map<Scope, Set<string>>;
function markComparator(
  syntax: ScopedProgram,
  arg: Oxc.CallExpression["arguments"][number] | undefined,
  comparators: Comparators,
) {
  if (arg?.type !== "Identifier") return;
  const scope = syntax.scopes.at(arg).declaringScope(arg.name);
  if (scope) comparators.getOrInsertComputed(scope, () => new Set()).add(arg.name);
}

function members(syntax: ScopedProgram, sites: Sites, comparators: Comparators): Oxc.VisitorObject {
  return {
    AssignmentExpression(node) {
      if (node.operator === "=" && node.left.type === "Identifier")
        assign(sites, node.right, syntax.scopes.at(node), { name: node.left.name });
    },
    MethodDefinition(node) {
      sites.set(node.value, {
        name: keyName(node.key) ?? "<computed>",
        form: node.kind === "constructor" ? "constructor" : "method",
        override: !!node.override,
      });
    },
    PropertyDefinition(node) {
      if (!node.value) return;
      assign(sites, node.value, syntax.scopes.at(node), {
        name: keyName(node.key) ?? "<computed>",
        override: !!node.override,
        typed: !!node.typeAnnotation,
      });
    },
    Property(node) {
      if (node.value.type !== "FunctionExpression" && node.value.type !== "ArrowFunctionExpression")
        return;
      const form = node.method
        ? "method"
        : node.value.type === "FunctionExpression"
          ? "function"
          : "arrow";
      sites.set(node.value, { name: keyName(node.key) ?? "<computed>", form });
    },
    CallExpression(node) {
      const callee = unwrap(node.callee);
      const comparator =
        callee.type === "MemberExpression" &&
        /^(?:sort|toSorted)$/u.test(propertyName(callee) ?? "");
      if (comparator) markComparator(syntax, node.arguments[0], comparators);
      for (const arg of node.arguments) {
        if (arg.type !== "FunctionExpression" && arg.type !== "ArrowFunctionExpression") continue;
        if (!sites.has(arg))
          sites.set(arg, { name: arg.id?.name ?? "<callback>", form: "callback", comparator });
      }
    },
  };
}

export function functionShapes(syntax: ScopedProgram) {
  const { program, scopes } = syntax;
  const visible = visibility(program);
  const sites: Sites = new Map();
  const comparators: Comparators = new Map();
  const visitor: Oxc.VisitorObject = {
    ...members(syntax, sites, comparators),
    VariableDeclaration: variables(syntax, sites, visible),
    FunctionDeclaration(node) {
      const name = node.id?.name ?? "default";
      sites.set(node, {
        name,
        form: "declaration",
        topLevel: visible.top.has(node.start),
        exported: visible.exported({ start: node.start, name }),
      });
    },
    ExportDefaultDeclaration(node) {
      const value = node.declaration;
      if (
        value.type === "FunctionDeclaration" ||
        value.type === "ClassDeclaration" ||
        value.type === "TSInterfaceDeclaration"
      )
        return;
      assign(sites, value, scopes.root, { name: "default", exported: true, topLevel: true });
    },
  };
  function collect() {
    const result: Shape[] = [];
    for (const [node, site] of sites) {
      if (!node.body) continue;
      const parent = scopes.at(node).parent;
      if (
        parent &&
        comparators.get(parent)?.has(site.name) &&
        !["method", "constructor"].includes(site.form)
      )
        site.comparator = true;
      result.push(shape(syntax, node, site));
    }
    return result;
  }
  return { visitor, collect };
}
