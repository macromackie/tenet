import type * as Oxc from "oxc-parser";
import { primitiveDispatch, projectedCall } from "./dispatch-keys.ts";
import { sensitive, bindProperties } from "./data.ts";
import type { Operations } from "./operations.ts";
import type { Scope, Binding } from "./scopes.ts";
import {
  driverBinding,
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

function factoryCallee(call: Oxc.CallExpression) {
  let callee = unwrap(call.callee);
  while (callee.type === "CallExpression") callee = unwrap(callee.callee);
  return callee;
}

function effectClass(log: Operations, scope: Scope, expr: Oxc.Expression) {
  const base = unwrap(expr);
  if (base.type !== "CallExpression") return false;
  const callee = factoryCallee(base);
  const name = effectBinding(log, reference(callee, scope)?.binding);
  return /^(?:Schema\.\w+|Data\.Tagged(?:Error|Class)|(?:Context|ServiceMap|Effect)\.Service)$/u.test(
    name ?? "",
  );
}

export function superclass(log: Operations, scope: Scope, node: Oxc.Class) {
  if (!node.superClass || effectClass(log, scope, node.superClass)) return;
  const base = reference(node.superClass, scope);
  if (!base || base.binding?.dynamic) log.source.gap(node.superClass.start, "dynamic superclass");
}

function validator(call: Oxc.CallExpression, scope: Scope) {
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
  return binding.callable || binding.specifier || binding.factory;
}

function localFactory(binding: Binding) {
  return binding.local && binding.factory;
}

function factory(log: Operations, scope: Scope, call: Oxc.CallExpression) {
  const callee = factoryCallee(call);
  const ref = reference(callee, scope);
  const binding = ref?.binding;
  const table = dispatchTable(scope, callee);
  if (table?.members.values().every(localFactory))
    return log.invoke(call.start, table.binding.name + "()", null);
  if (ordinaryHelper(binding) || validator(call, scope)) {
    const name = ref?.callee ?? staticMethod(callee);
    if (log.workspaceImport(binding))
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
  if (unresolved(binding) || (!suffix.length && entry.local && !entry.callable && !entry.factory))
    return log.source.gap(start, "unresolved dispatch target");
  log.invoke(start, [name, ...suffix].join("."), binding);
}

function dispatchTable(scope: Scope, expr: Oxc.Expression) {
  const binding = reference(expr, scope)?.binding;
  const table = binding?.index?.receiver;
  if (binding && table?.members?.size && !table.open) return { binding, members: table.members };
  return;
}

function dispatch(log: Operations, scope: Scope, expr: Oxc.Expression) {
  const suffix: string[] = [];
  let current = expr;
  while (current.type === "MemberExpression") {
    const key = propertyName(current);
    if (key === null) {
      const table = dispatchTable(scope, current);
      if (!table) return false;
      if (suffix.length) {
        if (!log.primitive || suffix.some(sensitive))
          log.data.checkIndex(table.binding, current.start);
      } else if (!table.members.values().every(localFactory))
        log.source.gap(current.start, "dynamic member binding");
      for (const [name, entry] of table.members)
        dispatchEntry(log, expr.start, name, entry, suffix);
      return true;
    }
    suffix.unshift(key);
    current = unwrap(current.object);
  }
  return false;
}

function callee(expr: Oxc.Expression, scope: Scope) {
  let ref = reference(expr, scope);
  if (expr.type === "MemberExpression" && /^(?:call|apply)$/u.test(propertyName(expr) ?? "")) {
    const base = reference(expr.object, scope);
    if (base?.binding || base?.callee === "eval") ref = base;
  }
  return ref;
}

function calledExpression(expression: Oxc.Expression): Oxc.Expression {
  const expr = unwrap(expression);
  if (expr.type === "SequenceExpression") {
    const last = expr.expressions.at(-1);
    if (last) return calledExpression(last);
  }
  return expr;
}
function invoke(log: Operations, scope: Scope, expression: Oxc.Expression): Reference | void {
  const expr = calledExpression(expression);
  const inner = expr.type === "AwaitExpression" ? calledExpression(expr.argument) : expr;
  if (inner.type === "CallExpression") return factory(log, scope, inner);
  return invokeTarget({ log, expr, scope, expression });
}
type Target = { log: Operations; expr: Oxc.Expression; scope: Scope; expression: Oxc.Expression };
function invokeTarget({ log, expr, scope, expression }: Target): Reference | void {
  if (primitiveDispatch({ log, expr, scope })) return;
  if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression")
    return log.invoke(expr.start, expr.id?.name ?? "anonymous", null);
  if (dispatch(log, scope, expr)) return;
  scope.noteUse(expr, true);
  const ref = callee(expr, scope);
  if (ref) {
    invokeReference(log, expression, ref);
    return ref;
  }
  const method = staticMethod(expr);
  if (method) return log.invoke(expression.start, "." + method, null);
  return log.source.gap(expression.start, "unsupported dynamic callee");
}

function invokeReference(log: Operations, expr: Oxc.Expression, ref: Reference) {
  const binding = ref.binding;
  if (binding?.index?.projected) {
    if (!log.data.checkIndex(binding, binding.index.start, expr.start)) return;
  } else if (binding && unresolved(binding)) {
    if (projectedCall({ log, binding })) return log.invoke(expr.start, ref.callee, binding);
    if (binding.index) log.source.gap(binding.index.start, "dynamic member binding");
    const reason = binding.unknownCallable ? "private field" : "dynamic member";
    return log.source.gap(expr.start, "unsupported dynamic callee (" + reason + ")");
  }
  log.invoke(expr.start, ref.callee, binding);
}

export function passed(
  log: Operations,
  scope: Scope,
  expression: Oxc.Expression,
  callback = false,
) {
  const expr = unwrap(expression);
  if (expr.type === "ConditionalExpression") {
    passed(log, scope, expr.consequent, callback);
    passed(log, scope, expr.alternate, callback);
    return;
  }
  if (expr.type === "LogicalExpression") {
    passed(log, scope, expr.left, callback);
    passed(log, scope, expr.right, callback);
    return;
  }
  scope.noteUse(expr, callback);
  const binding = reference(expr, scope)?.binding;
  if (binding) log.data.passed(binding, callback);
}

function callbackArgument(log: Operations, ref: Reference | void, index: number) {
  if (!ref) return false;
  const fn = ref.binding?.callable;
  if (!fn) return callbackPosition(ref.binding?.name ?? ref.callee, index);
  const param = fn.params[index];
  if (param?.type !== "Identifier") return false;
  return log.callbacks.has(param) || param.typeAnnotation?.typeAnnotation.type === "TSFunctionType";
}

function callbackPosition(name: string, index: number) {
  if (/(?:^|\.)(?:on|once|addEventListener)$/u.test(name)) return index === 1;
  if (/(?:^|\.)(?:register|subscribe|then)$/u.test(name)) return true;
  return (
    index === 0 &&
    /(?:^|\.)(?:map|flatMap|forEach|filter|find|some|every|reduce|sort|catch|finally|setTimeout|setInterval|queueMicrotask)$/u.test(
      name,
    )
  );
}

function mutation(scope: Scope, call: Oxc.CallExpression) {
  const callee = unwrap(call.callee);
  if (callee.type !== "MemberExpression") return;
  const method = propertyName(callee);
  if (!method) return;
  if (/^(?:push|unshift|splice|fill|copyWithin|reverse|sort|pop|shift)$/u.test(method))
    return reference(callee.object, scope)?.binding;
  if (!mutatesArgument(callee.object, scope, method)) return;
  const first = call.arguments[0];
  if (first && first.type !== "SpreadElement") return reference(first, scope)?.binding;
  return;
}

function mutatesArgument(object: Oxc.Expression, scope: Scope, method: string) {
  if (object.type !== "Identifier" || scope.lookup(object.name) !== undefined) return false;
  if (object.name === "Reflect") return /^(?:defineProperty|set|setPrototypeOf)$/u.test(method);
  return (
    object.name === "Object" &&
    /^(?:assign|defineProperties|defineProperty|setPrototypeOf)$/u.test(method)
  );
}

export function invocation(
  log: Operations,
  scope: Scope,
  node: Oxc.CallExpression | Oxc.NewExpression | Oxc.TaggedTemplateExpression,
) {
  if (node.type === "TaggedTemplateExpression") {
    invoke(log, scope, node.tag);
    for (const part of node.quasi.expressions) passed(log, scope, part);
    return;
  }
  const ref = invoke(log, scope, node.callee);
  if (node.type === "CallExpression") {
    const target = mutation(scope, node);
    if (target?.members) target.open = true;
  }
  for (const [index, arg] of node.arguments.entries())
    passed(
      log,
      scope,
      arg.type === "SpreadElement" ? arg.argument : arg,
      callbackArgument(log, ref, index),
    );
}

export function transaction(
  node: Oxc.CallExpression,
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
  if (param.type === "ObjectPattern") bindProperties({ scope: inner, pattern: param, binding });
}

function transactionBinding(node: Oxc.CallExpression, scope: Scope) {
  const name = "<transaction>";
  const method = valueBinding(node.callee, scope, name);
  if (!method || !/\.(?:savepoint|begin)$/u.test(method.name)) return;
  const receiver = { ...method, name: method.name.replace(/\.\w+$/u, "") };
  return driverBinding(name, receiver);
}
