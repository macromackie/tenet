import type * as Oxc from "oxc-parser";
import type { Binding, Scope } from "../syntax/scopes.ts";
import { primitiveName } from "./primitive-flow.ts";
import { reference } from "../syntax/expression-references.ts";
import { unwrap } from "../syntax/unwrap.ts";

type Fn = NonNullable<Binding["callable"]>;
export function returned(fn: Fn) {
  const body = fn.body;
  if (!body || fn.generator) return;
  if (body.type !== "BlockStatement") return unwrap(body);
  const [statement] = body.body;
  if (body.body.length === 1 && statement?.type === "ReturnStatement" && statement.argument)
    return unwrap(statement.argument);
  return;
}

export function component(fn: Fn) {
  const value = returned(fn);
  return value?.type === "JSXElement" || value?.type === "JSXFragment";
}

export function knownStoryCallback(key: string, fn: Fn) {
  if (key !== "play") return component(fn);
  return (
    fn.body?.type === "BlockStatement" &&
    fn.body.body.every((s) => s.type === "ExpressionStatement")
  );
}

export function knownFilter(fn: Oxc.Argument | undefined, scope: Scope) {
  if (fn?.type !== "ArrowFunctionExpression" || fn.async) return false;
  const body = returned(fn);
  if (body?.type !== "CallExpression" || body.callee.type !== "Identifier") return false;
  const target = scope.lookup(body.callee.name);
  return (
    !!target?.callable?.body &&
    !fn.params.some((param) => param.type === "Identifier" && param.name === target.name)
  );
}

export function aggregateArgument(arg: Oxc.Argument, scope: Scope) {
  if (arg.type === "SpreadElement") return true;
  const value = unwrap(arg);
  if (value.type === "ObjectExpression" || value.type === "ArrayExpression") return true;
  const ref = reference(value, scope);
  if (!ref) return false;
  const { binding, callee } = ref;
  if (binding && !binding.scalar) return true;
  return primitiveName({ ref: binding, name: callee.split(".")[0] ?? callee });
}

export function mutatedBindings(scope: Scope, writes: Set<string>) {
  const changed = new Set<Binding>();
  for (const name of writes) {
    const binding = scope.lookup(name);
    if (binding) changed.add(binding);
  }
  if (!changed.size) return;
  for (const [name, binding] of scope.names) {
    if (!binding) continue;
    const values = new Set([binding]);
    for (const value of values) {
      if (changed.has(value)) {
        writes.add(name);
        break;
      }
      if (value.members) for (const child of value.members.values()) values.add(child);
    }
  }
}
