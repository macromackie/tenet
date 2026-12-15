import type { Class, Expression, CallExpression } from "oxc-parser";
import type { Operations } from "./operations.ts";
import type { Scope, Binding } from "./bindings.ts";
import {
  type Reference,
  reference,
  member,
  propertyName,
  staticMethod,
  unresolved,
} from "./references.ts";
import { unwrap } from "./typescript.ts";

function effectBinding(log: Operations, binding: Binding | null | undefined) {
  if (binding?.specifier !== "effect" || binding.typeOnly) return;
  if (log.file.imports.some((edge) => edge.specifier === "effect" && edge.external))
    return binding.name;
  return undefined;
}

function effectFactory(call: CallExpression, name?: string) {
  if (name === "Effect.fn") {
    const first = call.arguments[0];
    return (
      first?.type === "TemplateLiteral" ||
      (first?.type === "Literal" && typeof first.value === "string")
    );
  }
  return (
    name === "Schema.is" ||
    name === "Schema.decodeUnknownEffect" ||
    (name === "Context.Service" && !call.arguments.length)
  );
}

function effectClass(log: Operations, scope: Scope, expr: Expression) {
  if (expr.type !== "CallExpression") return false;
  const callee = unwrap(expr.callee);
  if (callee.type !== "CallExpression")
    return effectBinding(log, reference(callee, scope)?.binding) === "Data.TaggedError";
  const inner = reference(callee.callee, scope);
  return !callee.arguments.length && effectBinding(log, inner?.binding) === "Context.Service";
}

export function superclass(log: Operations, scope: Scope, node: Class) {
  if (!node.superClass || effectClass(log, scope, node.superClass)) return;
  const base = reference(node.superClass, scope);
  if (!base || base.binding?.dynamic) log.source.gap(node.superClass.start, "dynamic superclass");
}

function libraryFactory(
  log: Operations,
  call: CallExpression,
  binding: Binding | null | undefined,
  scope: Scope,
) {
  if (effectFactory(call, effectBinding(log, binding))) return true;
  if (binding?.specifier === "bun:sqlite" && binding.name === "Database.transaction") return true;
  if (binding?.specifier === "bun:test" && binding.name === "test.each") return true;
  return validator(call, scope);
}

function validator(call: CallExpression, scope: Scope) {
  const callee = unwrap(call.callee);
  if (callee.type !== "MemberExpression" || propertyName(callee) !== "compile") return false;
  const ctor = unwrap(callee.object);
  if (ctor.type !== "NewExpression") return false;
  const module = reference(ctor.callee, scope)?.binding?.specifier;
  return module === "ajv" || module === "ajv/dist/2020.js";
}

function factory(log: Operations, scope: Scope, call: CallExpression) {
  const ref = reference(call.callee, scope);
  const binding = ref?.binding;
  if (binding?.factory || libraryFactory(log, call, binding, scope)) {
    const name = ref?.callee ?? staticMethod(call.callee);
    return log.invoke(call.start, name + "()", null);
  }
  if (binding?.specifier && log.file.imports.some((e) => e.specifier === binding.specifier && e.to))
    return log.invoke(call.start, binding.name + "()", binding, undefined, true);
  log.source.gap(call.start, "unsupported dynamic callee");
}

function dispatchEntry(
  log: Operations,
  start: number,
  name: string,
  entry: Binding,
  suffix: string[],
) {
  const binding = suffix.reduce(member, entry);
  if (unresolved(binding) || (!suffix.length && entry.local && !entry.callable))
    return log.source.gap(start, "unresolved dispatch target");
  log.invoke(start, [name, ...suffix].join("."), binding);
}

function dispatch(log: Operations, scope: Scope, expr: Expression) {
  const suffix: string[] = [];
  let current = expr;
  while (current.type === "MemberExpression") {
    const key = propertyName(current);
    if (key === null) {
      const table = reference(current.object, scope)?.binding;
      if (!table?.members?.size || table.open) return false;
      log.resolvedIndexes.add(current);
      for (const [name, entry] of table.members)
        dispatchEntry(log, expr.start, name, entry, suffix);
      return true;
    }
    suffix.unshift(key);
    current = unwrap(current.object);
  }
  return false;
}

function callee(expr: Expression, scope: Scope) {
  let ref = reference(expr, scope);
  if (expr.type === "MemberExpression" && /^(?:call|apply)$/u.test(propertyName(expr) ?? "")) {
    const base = reference(expr.object, scope);
    if (base?.binding || base?.callee === "eval") ref = base;
  }
  return ref;
}

function resolvedDataAccess(log: Operations, expr: Expression) {
  let current = expr;
  while (current.type === "MemberExpression") {
    if (propertyName(current) === null) log.resolvedIndexes.add(current);
    current = unwrap(current.object);
  }
}

export function invoke(log: Operations, scope: Scope, expression: Expression) {
  const expr = unwrap(expression);
  const inner = expr.type === "AwaitExpression" ? unwrap(expr.argument) : expr;
  if (inner.type === "CallExpression") return factory(log, scope, inner);
  if (dispatch(log, scope, expr)) return;
  const ref = callee(expr, scope);
  if (ref) return invokeReference(log, expression, ref);
  const method = staticMethod(expr);
  if (method) return log.invoke(expression.start, "." + method, null);
  log.source.gap(expression.start, "unsupported dynamic callee");
}

function invokeReference(log: Operations, expr: Expression, ref: Reference) {
  const binding = ref.binding;
  if (binding && unresolved(binding)) {
    const reason = binding.unknownCallable ? "private field" : "dynamic member";
    return log.source.gap(expr.start, "unsupported dynamic callee (" + reason + ")");
  }
  if (binding?.dynamic) resolvedDataAccess(log, unwrap(expr));
  log.invoke(expr.start, ref.callee, binding);
}
