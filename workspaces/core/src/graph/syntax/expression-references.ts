import type * as Oxc from "oxc-parser";
import { effectFunction } from "./effect-functions.ts";
import { request } from "./dynamic-imports.ts";
import { type Binding, type Scope, local, functionBinding, database } from "./scopes.ts";
import { unwrap } from "./typescript-syntax.ts";

// Only an absent name (undefined) can resolve to a global. A null binding shadows it.
export type Reference = { callee: string; binding: Binding | null | undefined };

const rootGlobals =
  /^(?:globalThis|window|global|Bun|Deno|process|eval|Function|fetch|require|fs|cp|child_process)(?:\.|$)/u;
const dataMethods =
  /\.(?:trim|trimStart|trimEnd|replace|includes|split|filter|map|test|get|search|find|toFixed|startsWith|runtime\.(?:run|register))$/u;

export function unresolved(binding: Binding) {
  return (
    binding.unknownCallable ||
    (binding.dynamic && !(binding.local && dataMethods.test(binding.name)))
  );
}

export function member(binding: Binding, property: string): Binding {
  if (binding.driver && /^(?:raw|exec|unsafe|begin|savepoint)$/u.test(property))
    return member(binding.driver, property);
  const known = binding.members?.get(property);
  if (known && !binding.open) return known;
  const name = binding.name === "*" ? property : binding.name + "." + property;
  const result = { ...binding, name, factory: false };
  delete result.instance;
  if (property !== "exec") delete result.callback;
  delete result.callable;
  delete result.members;
  delete result.scalarElements;
  delete result.scalar;
  if (binding.index)
    result.index = { start: binding.index.start, receiver: binding, projected: true };
  delete result.driver;
  delete result.unknownCallable;
  return result;
}

export function propertyName(expr: Oxc.MemberExpression) {
  const key = expr.property;
  if (key.type === "PrivateIdentifier") return "#" + key.name;
  if (!expr.computed && key.type === "Identifier") return key.name;
  if (key.type === "Literal" && (typeof key.value === "string" || typeof key.value === "number"))
    return String(key.value);
  return null;
}

function constantKey(key: Oxc.ObjectProperty["key"], scope: Scope) {
  if (key.type === "Identifier") return scope.lookup(key.name)?.scalar?.key;
  if (key.type === "MemberExpression") return reference(key, scope)?.binding?.scalar?.key;
  return;
}

function symbolKey({ expr, scope }: { expr: Oxc.MemberExpression; scope: Scope }) {
  if (
    expr.property.type === "MemberExpression" &&
    expr.property.object.type === "Identifier" &&
    expr.property.object.name === "Symbol" &&
    scope.lookup("Symbol") === undefined
  ) {
    const name = propertyName(expr.property);
    if (name && ["iterator", "asyncIterator", "dispose", "asyncDispose"].includes(name))
      return "Symbol." + name;
  }
  return;
}

function indexKey(expr: Oxc.MemberExpression, scope: Scope, base: Reference | null) {
  const key = propertyName(expr);
  if (key !== null) return key;
  const symbol = symbolKey({ expr, scope });
  if (symbol) return symbol;
  const value = constantKey(expr.property, scope);
  if (value === undefined) return null;
  if (typeof value === "number" || base?.binding?.members?.has(value)) return String(value);
  return null;
}

function unboundIndex(expr: Oxc.MemberExpression, base: Reference | null, property: string) {
  if (base?.binding?.members?.has(property)) return false;
  if (propertyName(expr) === null) return !property.startsWith("Symbol.");
  return (
    expr.computed && expr.property.type === "Literal" && typeof expr.property.value === "number"
  );
}

function externalReceiver(base: Reference | null) {
  if (!base) return false;
  const { binding, callee } = base;
  if (binding?.specifier || (binding?.dynamic && !binding.local)) return true;
  const receiver = binding?.name ?? callee;
  return receiver !== "process.env" && rootGlobals.test(receiver);
}

function indexed(
  expr: Oxc.MemberExpression,
  base: Reference | null,
  property: string | null,
): Reference {
  const name = (base?.callee ?? "<value>") + "." + (property ?? "[key]");
  const external = externalReceiver(base);
  const binding: Binding = { specifier: null, name, local: !external, dynamic: true };
  if (base?.callee === "process.env" && base.binding === undefined) binding.scalar = {};
  if (property === null) binding.index = { start: expr.start, receiver: base?.binding };
  return { callee: name, binding };
}

function privateReference(
  scope: Scope,
  expr: Oxc.MemberExpression,
  base: Reference | null,
  property: string,
) {
  const entry = scope.privateMember(property);
  if (!entry) return indexed(expr, base, property);
  const callee = (base?.callee ?? "<value>") + "." + property;
  const binding =
    entry.written && !entry.binding.instance
      ? { ...local(property), unknownCallable: true }
      : entry.binding;
  return { callee, binding };
}

function lookup(expr: Oxc.MemberExpression, scope: Scope) {
  const base = reference(expr.object, scope);
  const property = indexKey(expr, scope, base);
  if (property === null) return indexed(expr, base, null);
  if (expr.property.type === "PrivateIdentifier")
    return privateReference(scope, expr, base, property);
  if (unboundIndex(expr, base, property)) return indexed(expr, base, property);
  if (!base && property.startsWith("Symbol.") && propertyName(expr) === null)
    return { callee: "." + property, binding: null };
  if (!base || !property) return null;
  const binding = base.binding && member(base.binding, property);
  return { callee: base.callee + "." + property, binding };
}

export function reference(node: Oxc.Expression, scope: Scope): Reference | null {
  const expr = unwrap(node);
  if (expr.type === "Identifier") return { callee: expr.name, binding: scope.lookup(expr.name) };
  if (expr.type === "ThisExpression") return { callee: "this", binding: null };
  if (expr.type === "Super") return { callee: "super", binding: null };
  if (expr.type === "MemberExpression") return lookup(expr, scope);
  if (expr.type === "ObjectExpression" || expr.type === "ArrayExpression")
    return { callee: "<literal>", binding: aggregate(expr, scope) };
  if (expr.type === "LogicalExpression") return choice(scope, expr.left, expr.right);
  if (expr.type === "ConditionalExpression") return choice(scope, expr.consequent, expr.alternate);
  return produced(expr, scope);
}

function choice(scope: Scope, left: Oxc.Expression, right: Oxc.Expression): Reference | null {
  const index = reference(left, scope)?.binding?.index ?? reference(right, scope)?.binding?.index;
  if (!index) return null;
  const binding = {
    ...local("<choice>"),
    dynamic: true,
    index: { start: index.start, receiver: null },
  };
  return { callee: binding.name, binding };
}

function produced(expr: Oxc.Expression, scope: Scope): Reference | null {
  const shadowedRequire = expr.type === "CallExpression" && scope.lookup("require") !== undefined;
  const specifier = shadowedRequire ? null : request(expr);
  if (specifier) return { callee: specifier, binding: { specifier, name: "*" } };
  if (expr.type !== "CallExpression" && expr.type !== "NewExpression") return null;
  const constructor = reference(expr.callee, scope);
  if (!constructor) return null;
  const factory = alias(constructor);
  const callee = constructor.callee + "()";
  const binding = driverBinding(callee, factory);
  return binding ? { callee, binding } : null;
}

export function driverBinding(callee: string, factory: Binding | null) {
  if (factory && database(factory)) return factory;
  // A local barrel can forward a driver constructor. Defer proof to the export linker.
  if (factory?.workspace) return { ...local(callee), driver: factory };
  return null;
}

function alias(ref: Reference | null) {
  if (!ref) return null;
  const { binding, callee } = ref;
  if (binding !== undefined) return binding;
  if (/^(?:postgres|sql)(?:\.(?:unsafe|begin|savepoint))?$/u.test(callee))
    return { name: callee, specifier: null };
  if (!rootGlobals.test(callee)) return null;
  const name = callee.replace(/^(?:globalThis|window|global)\./u, "");
  return { name, specifier: null };
}

export function valueBinding(value: Oxc.Expression, scope: Scope, name: string): Binding | null {
  const expr = unwrap(value);
  if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression")
    return functionBinding(name, expr);
  if (expr.type === "CallExpression") {
    const result = effectFunction({ expr, scope, name });
    if (result) return result;
  }
  const scalar = scalarValue(expr, scope);
  if (scalar) return { ...local(name), scalar };
  return alias(reference(expr, scope));
}

function signedNumber(expr: Oxc.Expression): Binding["scalar"] {
  if (expr.type !== "UnaryExpression" || !/^[+-]$/u.test(expr.operator)) return;
  const value = unwrap(expr.argument);
  if (value.type === "Literal" && typeof value.value === "number")
    return { key: expr.operator === "-" ? -value.value : value.value };
  return;
}

function scalarValue(expr: Oxc.Expression, scope: Scope): Binding["scalar"] {
  if (expr.type === "Literal") {
    const value = expr.value;
    if (typeof value === "string" || typeof value === "number") return { key: value };
    return "regex" in expr ? undefined : {};
  }
  if (
    expr.type === "Identifier" &&
    expr.name === "undefined" &&
    scope.lookup(expr.name) === undefined
  )
    return {};
  if (
    expr.type === "TemplateLiteral" &&
    expr.expressions.every((part) => valueBinding(part, scope, "")?.scalar)
  )
    return {};
  return signedNumber(expr);
}

function arrayBinding(expr: Oxc.ArrayExpression, scope: Scope): Binding {
  const members = new Map<string, Binding>();
  const binding = { ...local("<array>"), members, open: false };
  for (const item of expr.elements) {
    const key = String(members.size);
    if (!item) members.set(key, { ...local(key), scalar: {} });
    else if (item.type === "SpreadElement") {
      const source = reference(item.argument, scope)?.binding;
      if (!source?.members || source.open) binding.open = true;
      else for (const value of source.members.values()) members.set(String(members.size), value);
    } else members.set(key, entry(item, scope, key));
  }
  return binding;
}

function spread(members: Map<string, Binding>, source?: Binding | null) {
  for (const [name, child] of source?.members ?? []) members.set(name, child);
  return source?.members && !source.open;
}

function entry(value: Oxc.Expression, scope: Scope, name: string): Binding {
  return valueBinding(value, scope, name) ?? { ...local(name), dynamic: true };
}

function aggregate(expr: Oxc.ObjectExpression | Oxc.ArrayExpression, scope: Scope): Binding {
  if (expr.type === "ArrayExpression") return arrayBinding(expr, scope);
  const members = new Map<string, Binding>();
  const binding = { ...local("<literal>"), members, open: false };
  for (const prop of expr.properties) {
    if (prop.type === "SpreadElement") {
      const source = reference(prop.argument, scope)?.binding;
      if (!spread(members, source)) binding.open = true;
      continue;
    }
    let name = objectKey(prop);
    if (name === null && prop.computed) {
      const key = constantKey(prop.key, scope);
      if (key !== undefined) name = String(key);
    }
    if (!name) binding.open = true;
    else members.set(name, entry(prop.value, scope, name));
  }
  return binding;
}

export function objectKey(prop: Pick<Oxc.ObjectProperty, "key" | "computed">) {
  const key = prop.key;
  if (key.type === "Literal") return String(key.value);
  if (!prop.computed && key.type === "Identifier") return key.name;
  return null;
}

export function staticMethod(expr: Oxc.Expression) {
  const inner = unwrap(expr);
  if (inner.type !== "MemberExpression") return null;
  const name = propertyName(inner);
  if (!name) return null;
  let current: Oxc.Expression = unwrap(inner.object);
  while (current.type === "MemberExpression") {
    if (propertyName(current) === null) return null;
    current = unwrap(current.object);
  }
  return name;
}
