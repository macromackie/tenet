import type { Class, Expression, CallExpression } from "oxc-parser";
import type { Operations } from "./operations.ts";
import type { Scope, Binding } from "./bindings.ts";
import {
  driverBinding,
  bindProperties,
  valueBinding,
  type Reference,
  reference,
  member,
  propertyName,
  staticMethod,
  unresolved,
} from "./references.ts";
import type { lexicalScopes } from "./scopes.ts";
import { unwrap } from "./typescript.ts";

function effectBinding(log: Operations, binding: Binding | null | undefined) {
  if (!binding?.specifier || binding.typeOnly || binding.dynamic) return;
  const module = binding.specifier;
  if (!/^effect(?:\/\w+)?$/u.test(module)) return;
  if (!log.file.imports.some((edge) => edge.specifier === module && edge.external)) return;
  return module === "effect" ? binding.name : module.slice(7) + "." + binding.name;
}

function factoryCallee(call: CallExpression) {
  let callee = unwrap(call.callee);
  while (callee.type === "CallExpression") callee = unwrap(callee.callee);
  return callee;
}

function effectClass(log: Operations, scope: Scope, expr: Expression) {
  const base = unwrap(expr);
  if (base.type !== "CallExpression") return false;
  const callee = factoryCallee(base);
  const name = effectBinding(log, reference(callee, scope)?.binding);
  return /^(?:Schema\.\w+|Data\.Tagged(?:Error|Class)|(?:Context|ServiceMap|Effect)\.Service)$/u.test(
    name ?? "",
  );
}

export function superclass(log: Operations, scope: Scope, node: Class) {
  if (!node.superClass || effectClass(log, scope, node.superClass)) return;
  const base = reference(node.superClass, scope);
  if (!base || base.binding?.dynamic) log.source.gap(node.superClass.start, "dynamic superclass");
}

function validator(call: CallExpression, scope: Scope) {
  const callee = unwrap(call.callee);
  if (callee.type !== "MemberExpression" || propertyName(callee) !== "compile") return false;
  const ctor = unwrap(callee.object);
  if (ctor.type !== "NewExpression") return false;
  const module = reference(ctor.callee, scope)?.binding?.specifier;
  return module === "ajv" || module === "ajv/dist/2020.js";
}

function ordinaryHelper(binding: Binding | null | undefined) {
  if (!binding || binding.dynamic || binding.unknownCallable || binding.typeOnly) return false;
  if (/(?:^|\.)(?:eval|Function|require|import)$/u.test(binding.name)) return false;
  return binding.callable || binding.specifier;
}

function factory(log: Operations, scope: Scope, call: CallExpression) {
  const callee = factoryCallee(call);
  const ref = reference(callee, scope);
  const binding = ref?.binding;
  if (ordinaryHelper(binding) || validator(call, scope)) {
    const name = ref?.callee ?? staticMethod(callee);
    if (
      binding?.specifier &&
      log.file.imports.some((e) => e.specifier === binding.specifier && e.to)
    )
      return log.invoke(call.start, binding.name + "()", binding, undefined, true);
    return log.invoke(call.start, name + "()", null);
  }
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
  if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression")
    return log.invoke(expr.start, expr.id?.name ?? "anonymous", null);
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

export function transaction(
  node: CallExpression,
  scope: Scope,
  functions: ReturnType<typeof lexicalScopes>["functions"],
) {
  const callback = node.arguments.at(-1);
  if (callback?.type !== "FunctionExpression" && callback?.type !== "ArrowFunctionExpression")
    return;
  const param = callback.params[0];
  const inner = functions.get(callback);
  if (!param || !inner) return;
  const binding = transactionBinding(node, scope);
  if (!binding) return;
  if (param.type === "Identifier") inner.names.set(param.name, binding);
  if (param.type === "ObjectPattern") bindProperties(inner, param, binding);
}

function transactionBinding(node: CallExpression, scope: Scope) {
  const name = "<transaction>";
  const method = valueBinding(node.callee, scope, name);
  if (!method || !/\.(?:savepoint|begin)$/u.test(method.name)) return;
  const receiver = { ...method, name: method.name.replace(/\.\w+$/u, "") };
  return driverBinding(name, receiver);
}
