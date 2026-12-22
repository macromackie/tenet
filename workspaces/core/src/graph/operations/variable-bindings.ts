import type * as Oxc from "oxc-parser";
import { objectKey, member, propertyName, valueBinding } from "../syntax/expression-references.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type { Operations } from "./operation-log.ts";
import type { Binding, Scope } from "../syntax/scopes.ts";

function frozen(callee: Oxc.Expression, scope: Scope) {
  return (
    callee.type === "Identifier" && callee.name === "Object" && scope.lookup("Object") === undefined
  );
}

function boundFunction(receiver: Oxc.Expression, scope: Scope, name: string) {
  const fn = valueBinding(receiver, scope, name);
  if (fn?.specifier || fn?.callable) return fn;
  return null;
}
function initializer(value: Oxc.Expression, scope: Scope, name: string) {
  const expr = unwrap(value);
  if (expr.type === "CallExpression") {
    const callee = unwrap(expr.callee);
    if (callee.type === "MemberExpression") {
      const key = propertyName(callee);
      const [arg] = expr.arguments;
      if (key === "freeze" && frozen(callee.object, scope) && arg && arg.type !== "SpreadElement")
        return valueBinding(arg, scope, name);
      if (key === "bind") return boundFunction(callee.object, scope, name);
    }
  }
  return valueBinding(expr, scope, name);
}

function dynamicModule(log: Operations, value: Oxc.Expression) {
  const expr = unwrap(value);
  if (expr.type !== "AwaitExpression" || expr.argument.type !== "ImportExpression") return;
  const { line, column } = log.source.at(expr.argument.start);
  const edge = log.file.imports.find(
    (e) => e.kind === "dynamic" && e.line === line && e.column === column,
  );
  if (edge) return { specifier: edge.specifier, name: "*", workspace: !!edge.to };
  return;
}

export function alias(log: Operations, node: Oxc.VariableDeclarator, scope: Scope) {
  if (!node.init) return;
  const binding =
    dynamicModule(log, node.init) ??
    initializer(node.init, scope, node.id.type === "Identifier" ? node.id.name : "<pattern>");
  if (!binding) return;
  if (node.id.type === "Identifier") {
    scope.names.set(node.id.name, binding);
    const callable = scope.usedBeforeBinding.get(node.id.name);
    if (callable !== undefined) log.data.passed(binding, callable);
    return;
  }
  if (node.id.type === "ArrayPattern") return bindElements(scope, node.id, binding);
  if (node.id.type !== "ObjectPattern")
    return log.source.gap(node.start, "unsupported import binding");
  bindProperties({
    scope,
    pattern: node.id,
    binding,
    unsupported: (start) => log.source.gap(start, "unsupported import binding"),
  });
}

function bindElements(scope: Scope, pattern: Oxc.ArrayPattern, binding: Binding) {
  for (const [i, element] of pattern.elements.entries()) {
    if (element?.type === "Identifier") scope.names.set(element.name, member(binding, String(i)));
  }
}

type Scopes = ScopedProgram["scopes"];
type Resolver = (node: Oxc.Expression) => Oxc.Expression;
function namespace(binding: Binding) {
  return binding.name === "*" || binding.specifier === "effect";
}
export function importedCallable(
  expr: Oxc.Expression,
  scopes: Scopes,
  resolve: Resolver,
): Binding | undefined {
  const callee = resolve(expr);
  if (callee.type === "Identifier") {
    const binding = scopes.at(callee).lookup(callee.name);
    if (binding?.specifier && !binding.typeOnly) return binding;
  } else if (callee.type === "MemberExpression") {
    const key = propertyName(callee);
    const root = resolve(callee.object);
    if (!key || root.type !== "Identifier") return;
    const binding = importedCallable(root, scopes, resolve);
    if (binding && namespace(binding)) return member(binding, key);
  }
  return;
}

export function schemaPredicate(expr: Oxc.Expression, scopes: Scopes, resolve: Resolver) {
  if (expr.type !== "CallExpression" || expr.arguments.length !== 1) return false;
  const ref = importedCallable(expr.callee, scopes, resolve);
  return (
    (ref?.specifier === "effect" && ref.name === "Schema.is") ||
    (ref?.specifier === "effect/Schema" && ref.name === "is")
  );
}

function patternTarget(value: Oxc.BindingProperty["value"]) {
  if (
    value.type === "AssignmentPattern" &&
    value.right.type === "ArrayExpression" &&
    !value.right.elements.length
  )
    return value.left;
  return value;
}

type Pattern = {
  scope: Scope;
  pattern: Oxc.ObjectPattern;
  binding: Binding;
  unsupported?: (start: number) => void;
};
export function bindProperties({ scope, pattern, binding, unsupported }: Pattern) {
  for (const prop of pattern.properties) {
    if (prop.type === "RestElement" && prop.argument.type === "Identifier") {
      scope.names.set(prop.argument.name, binding);
      continue;
    }
    if (prop.type === "Property") {
      const target = patternTarget(prop.value);
      const key = objectKey(prop);
      if (key && target.type === "Identifier") {
        scope.names.set(target.name, member(binding, key));
        continue;
      }
    }
    unsupported?.(prop.start);
  }
}
