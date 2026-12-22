import { closedFor } from "./primitive-flow.ts";
import { Effect } from "effect";
import { Visitor, type Program, type CallExpression, type Expression } from "oxc-parser";
import { syntaxScopes } from "../syntax/scope-visitor.ts";
import type { Scope, Binding } from "../syntax/scopes.ts";
import type { Operations } from "./operation-log.ts";
import type { ParseFile } from "../resolution/parser.ts";
import {
  propertyName,
  reference,
  staticMethod,
  member,
  unresolved,
} from "../syntax/expression-references.ts";
import { sensitive } from "./data-bindings.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";

function strings(array: import("oxc-parser").ArrayExpression) {
  const keys: string[] = [];
  for (const value of array.elements) {
    if (
      value?.type !== "Literal" ||
      typeof value.value !== "string" ||
      !/^[$\w]+$/u.test(value.value) ||
      sensitive(value.value)
    )
      return;
    keys.push(value.value);
  }
  return keys;
}

function literals({ program, init }: { program: Program; init: Expression }) {
  if (init.type !== "CallExpression" || init.arguments.length !== 1) return;
  const binding = reference(init.callee, syntaxScopes(program).root)?.binding;
  if (binding?.specifier !== "effect" || binding.name !== "Schema.Literals") return;
  const [array] = init.arguments;
  if (array?.type !== "ArrayExpression" || !array.elements.length) return;
  return strings(array);
}

function exported({ program, name }: { program: Program; name: string }) {
  for (const node of program.body) {
    if (node.type !== "ExportNamedDeclaration") continue;
    const decl = node.declaration;
    if (decl?.type !== "VariableDeclaration" || decl.kind !== "const") continue;
    for (const { id, init } of decl.declarations)
      if (init && id.type === "Identifier" && id.name === name) return literals({ program, init });
  }
  return;
}

function schema({ program, callee }: { program: Program; callee: CallExpression["callee"] }) {
  if (callee.type !== "MemberExpression" || propertyName(callee) !== null) return;
  const { object, property } = callee;
  if (object.type !== "Identifier" || property.type !== "Identifier") return;
  const scope = syntaxScopes(program).at(property);
  if (scope.lookup(object.name) !== null) return;
  return parameterSchema({ scope, name: property.name });
}
function parameterSchema({ scope, name }: { scope: Scope; name: string }) {
  const owner = scope.declaringScope(name);
  const parameter = owner?.parameters?.find((p) => p.type === "Identifier" && p.name === name);
  if (parameter?.type !== "Identifier") return;
  const type = parameter.typeAnnotation?.typeAnnotation;
  if (type?.type !== "TSTypeQuery" || type.exprName.type !== "TSQualifiedName") return;
  return typeOrigin({ scope, type: type.exprName });
}
function typeOrigin({ scope, type }: { scope: Scope; type: import("oxc-parser").TSQualifiedName }) {
  const { left, right } = type;
  if (left.type !== "Identifier" || right.name !== "Type") return;
  return scope.lookup(left.name);
}

// Resolve the literal keys of a schema-typed parameter in this frozen revision.
// Open receivers and unknown or sensitive keys retain normal dispatch checks.
export const dispatchKeys = Effect.fnUntraced(function* ({
  program,
  log,
  parse,
}: {
  program: Program;
  log: Operations;
  parse: ParseFile;
}) {
  if (!closedFor(parse, log.file.path)) {
    log.data.primitive = false;
    return;
  }
  const requests = new Map<Expression, { path: string; name: string; key: string }>();
  const written = new Set<string>();
  new Visitor({
    CallExpression({ callee }) {
      if (callee.type !== "MemberExpression" || callee.property.type !== "Identifier") return;
      const ref = schema({ program, callee });
      if (!ref?.specifier) return;
      const edge = log.file.imports.find((i) => i.specifier === ref.specifier);
      if (edge?.to)
        requests.set(callee, { path: edge.to, name: ref.name, key: callee.property.name });
    },
    AssignmentExpression({ left }) {
      if (left.type === "Identifier") written.add(left.name);
    },
  }).visit(program);
  for (const [callee, { path, name, key }] of requests) {
    if (written.has(key)) continue;
    const file = yield* parse(path);
    if (!file.value || !file.program || file.gaps.length) continue;
    const keys = exported({ program: file.program, name });
    if (keys) log.keys.set(callee, keys);
  }
});

export function projectedCall({ log, binding }: { log: Operations; binding: Binding }) {
  return (
    log.primitive &&
    binding.local &&
    binding.dynamic &&
    !binding.index &&
    binding.name.includes(".") &&
    !sensitive(binding.name)
  );
}

type Dispatch = { log: Operations; expr: Expression; scope: Scope };
function yielded({ log, expr }: Dispatch) {
  if (expr.type !== "YieldExpression" || !expr.delegate || expr.argument?.type !== "CallExpression")
    return false;
  const name = staticMethod(expr.argument.callee);
  if (!name || sensitive(name)) return false;
  log.invoke(expr.start, "yield* ." + name + "()", null);
  return true;
}

export function primitiveDispatch(input: Dispatch) {
  const { log, expr, scope } = input;
  if (!log.primitive) return false;
  if (yielded(input)) return true;
  const keys = log.keys.get(expr);
  if (
    !keys ||
    expr.type !== "MemberExpression" ||
    expr.object.type !== "Identifier" ||
    scope.lookup(expr.object.name) !== null
  )
    return false;
  for (const key of keys) log.invoke(expr.start, expr.object.name + "." + key, null);
  return true;
}

export function localFactory(binding: Binding) {
  return binding.local && binding.factory;
}

function dispatchEntry(
  log: Operations,
  start: number,
  name: string,
  entry: Binding,
  suffix: string[],
) {
  const binding = suffix.reduce(member, entry);
  const directCall = suffix.length === 0;
  const uncallable = entry.local && !entry.callable && !entry.factory;
  if (unresolved(binding) || (directCall && uncallable))
    return log.source.gap(start, "unresolved dispatch target");
  log.invoke(start, [name, ...suffix].join("."), binding);
}

export function dispatchTable(scope: Scope, expr: Expression) {
  const binding = reference(expr, scope)?.binding;
  const table = binding?.index?.receiver;
  if (binding && table?.members?.size && !table.open) return { binding, members: table.members };
  return;
}

export function dispatch(log: Operations, scope: Scope, expr: Expression) {
  const suffix: string[] = [];
  let current = expr;
  while (current.type === "MemberExpression") {
    const key = propertyName(current);
    if (key === null) {
      const table = dispatchTable(scope, current);
      if (!table) return false;
      if (suffix.length === 0) {
        if (!table.members.values().every(localFactory)) {
          log.source.gap(current.start, "dynamic member binding");
        }
      } else {
        const needsProof = !log.primitive || suffix.some(sensitive);
        if (needsProof) log.data.checkIndex(table.binding, current.start);
      }
      for (const [name, entry] of table.members)
        dispatchEntry(log, expr.start, name, entry, suffix);
      return true;
    }
    suffix.unshift(key);
    current = unwrap(current.object);
  }
  return false;
}
