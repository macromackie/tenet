import type {
  Expression,
  MemberExpression,
  ObjectExpression,
  ObjectPattern,
  ArrayExpression,
  ObjectProperty,
} from "oxc-parser";
import { request, type Binding, type Scope } from "./bindings.ts";
import { local, functionBinding, database } from "./scopes.ts";
import { unwrap } from "./typescript.ts";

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
  if (known) return known;
  const name = binding.name === "*" ? property : binding.name + "." + property;
  const result = { ...binding, name, factory: false, callable: false };
  delete result.members;
  delete result.driver;
  delete result.unknownCallable;
  return result;
}

export function propertyName(expr: MemberExpression) {
  const key = expr.property;
  if (key.type === "PrivateIdentifier") return "#" + key.name;
  if (!expr.computed && key.type === "Identifier") return key.name;
  if (key.type === "Literal" && (typeof key.value === "string" || typeof key.value === "number"))
    return String(key.value);
  return null;
}

export function dynamicLookup(expr: MemberExpression, base: Reference | null, scope: Scope) {
  if (externalReceiver(base)) return true;
  const object = unwrap(expr.object);
  return object.type === "Identifier" && scope.unknownReceiver(object.name);
}

function externalReceiver(base: Reference | null) {
  if (!base) return false;
  const { binding, callee } = base;
  if (binding?.specifier || (binding?.dynamic && !binding.local)) return true;
  const receiver = binding?.name ?? callee;
  return receiver !== "process.env" && rootGlobals.test(receiver);
}

function indexed(expr: MemberExpression, base: Reference | null): Reference {
  const name = (base?.callee ?? "<value>") + "." + (propertyName(expr) ?? "[key]");
  const external = externalReceiver(base);
  return { callee: name, binding: { specifier: null, name, local: !external, dynamic: true } };
}

function unboundIndex(expr: MemberExpression, base: Reference | null, property: string) {
  if (base?.binding?.members?.has(property)) return false;
  return (
    expr.computed && expr.property.type === "Literal" && typeof expr.property.value === "number"
  );
}

function privateReference(
  scope: Scope,
  expr: MemberExpression,
  base: Reference | null,
  property: string,
) {
  const entry = scope.privateMember(property);
  if (!entry) return indexed(expr, base);
  const callee = (base?.callee ?? "<value>") + "." + property;
  const binding = entry.written ? { ...local(property), unknownCallable: true } : entry.binding;
  return { callee, binding };
}

function lookup(expr: MemberExpression, scope: Scope) {
  const base = reference(expr.object, scope);
  const property = propertyName(expr);
  if (property === null) return indexed(expr, base);
  if (expr.property.type === "PrivateIdentifier")
    return privateReference(scope, expr, base, property);
  if (unboundIndex(expr, base, property)) return indexed(expr, base);
  if (!base || !property) return null;
  const binding = base.binding && member(base.binding, property);
  return { callee: base.callee + "." + property, binding };
}

export function reference(node: Expression, scope: Scope): Reference | null {
  const expr = unwrap(node);
  if (expr.type === "Identifier") return { callee: expr.name, binding: scope.lookup(expr.name) };
  if (expr.type === "ThisExpression") return { callee: "this", binding: null };
  if (expr.type === "Super") return { callee: "super", binding: null };
  if (expr.type === "MemberExpression") return lookup(expr, scope);
  if (expr.type === "ObjectExpression" || expr.type === "ArrayExpression")
    return { callee: "<literal>", binding: aggregate(expr, scope) };
  return produced(expr, scope);
}

function produced(expr: Expression, scope: Scope): Reference | null {
  const specifier =
    expr.type === "CallExpression" && scope.lookup("require") !== undefined ? null : request(expr);
  if (specifier) return { callee: specifier, binding: { specifier, name: "*" } };
  if (expr.type !== "CallExpression" && expr.type !== "NewExpression") return null;
  const ref = reference(expr.callee, scope);
  if (!ref) return null;
  const factory = alias(ref);
  const callee = ref.callee + "()";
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
  if (
    ref.binding === undefined &&
    /^(?:postgres|sql)(?:\.(?:unsafe|begin|savepoint))?$/u.test(ref.callee)
  )
    return { name: ref.callee, specifier: null };
  if (ref.binding === undefined && rootGlobals.test(ref.callee))
    return { name: ref.callee.replace(/^(?:globalThis|window|global)\./u, ""), specifier: null };
  return ref.binding ?? null;
}

export function valueBinding(value: Expression, scope: Scope, name: string): Binding | null {
  const expr = unwrap(value);
  if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression")
    return functionBinding(name, expr);
  return alias(reference(expr, scope));
}

function arrayBinding(expr: ArrayExpression, scope: Scope): Binding {
  const members = new Map<string, Binding>();
  const binding = { ...local("<array>"), members, open: false };
  for (const item of expr.elements) {
    const key = String(members.size);
    if (!item) members.set(key, local(key));
    else if (item.type === "SpreadElement") {
      const source = reference(item.argument, scope)?.binding;
      if (!source?.members || source.open) binding.open = true;
      else for (const value of source.members.values()) members.set(String(members.size), value);
    } else members.set(key, entry(item, scope, key));
  }
  return binding;
}

function spread(members: Map<string, Binding>, source?: Binding | null) {
  for (const [name, b] of source?.members ?? []) members.set(name, b);
  return source?.members && !source.open;
}

function entry(value: Expression, scope: Scope, name: string): Binding {
  const binding = valueBinding(value, scope, name);
  if (binding) return binding;
  const expr = unwrap(value);
  if (expr.type === "Identifier" && scope.lookup(expr.name) === undefined)
    return { ...local(expr.name), dynamic: true };
  return local(name);
}

function aggregate(expr: ObjectExpression | ArrayExpression, scope: Scope): Binding {
  if (expr.type === "ArrayExpression") return arrayBinding(expr, scope);
  const members = new Map<string, Binding>();
  const binding = { ...local("<literal>"), members, open: false };
  for (const prop of expr.properties) {
    if (prop.type === "SpreadElement") {
      const source = reference(prop.argument, scope)?.binding;
      if (!spread(members, source)) binding.open = true;
      continue;
    }
    const name = objectKey(prop);
    if (!name) binding.open = true;
    else members.set(name, entry(prop.value, scope, name));
  }
  return binding;
}

export function objectKey(prop: Pick<ObjectProperty, "key" | "computed">) {
  const key = prop.key;
  let name = key.type === "Literal" ? String(key.value) : null;
  if (!prop.computed && key.type === "Identifier") name = key.name;
  return name;
}

export function staticMethod(expr: Expression) {
  const inner = unwrap(expr);
  if (inner.type !== "MemberExpression") return null;
  const name = propertyName(inner);
  if (!name) return null;
  let current: Expression = unwrap(inner.object);
  while (current.type === "MemberExpression") {
    if (propertyName(current) === null) return null;
    current = unwrap(current.object);
  }
  return name;
}

export function bindProperties(
  scope: Scope,
  pattern: ObjectPattern,
  binding: Binding,
  unsupported?: (start: number) => void,
) {
  for (const prop of pattern.properties) {
    if (prop.type === "Property" && prop.value.type === "Identifier") {
      const key = objectKey(prop);
      if (key) {
        scope.names.set(prop.value.name, member(binding, key));
        continue;
      }
    }
    unsupported?.(prop.start);
  }
}
