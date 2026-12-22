import type * as Oxc from "oxc-parser";
import type { Binding, Scope } from "../syntax/scopes.ts";
import { databaseType } from "../syntax/scopes.ts";
import { propertyName, reference } from "../syntax/expression-references.ts";
import type { lexicalScopes } from "../syntax/scope-visitor.ts";
import type { Operations } from "./operation-log.ts";

function acceptsDatabase(param: Oxc.ParamPattern, scope: Scope) {
  if (param.type !== "Identifier") return false;
  const type = param.typeAnnotation?.typeAnnotation;
  if (type?.type !== "TSFunctionType") return false;
  const first = type.params[0];
  if (first?.type !== "Identifier") return false;
  const db = databaseType(scope, first.typeAnnotation?.typeAnnotation);
  return db?.specifier === "node:sqlite" && db.name === "DatabaseSync";
}

export function sqliteMethods(node: Oxc.Class, scope: Scope) {
  const methods: string[] = [];
  for (const item of node.body.body) {
    if (
      item.type !== "MethodDefinition" ||
      item.static ||
      item.computed ||
      item.key.type !== "Identifier" ||
      !item.value.body
    )
      continue;
    for (const [index, param] of item.value.params.entries()) {
      if (acceptsDatabase(param, scope)) methods.push(item.key.name + "#" + index);
    }
  }
  return methods;
}

type Call = {
  log: Operations;
  node: Oxc.CallExpression;
  scope: Scope;
  functions: ReturnType<typeof lexicalScopes>["functions"];
};
function receiverType(node: Oxc.MemberExpression, scope: Scope) {
  const receiver = reference(node.object, scope)?.binding;
  return receiver?.instance ?? receiver?.driver;
}

function localParameter(call: Call, index: number) {
  const { callee } = call.node;
  if (callee.type !== "Identifier") return;
  const fn = call.scope.lookup(callee.name)?.callable;
  const param = fn?.params[index];
  const inner = fn && call.functions.get(fn);
  if (param && inner && acceptsDatabase(param, inner))
    return { specifier: "node:sqlite", name: "DatabaseSync" };
  return;
}

function callbackOwner({ log, node, scope }: Call) {
  const { callee } = node;
  if (callee.type !== "MemberExpression") return;
  const method = propertyName(callee);
  const origin = receiverType(callee, scope);
  if (!method || !origin?.specifier || origin.typeOnly) return;
  const path = log.file.imports.find((edge) => edge.specifier === origin.specifier)?.to;
  if (path) return { path, name: origin.name, method };
  return;
}

function callbackParameter(arg: Oxc.Expression, functions: Call["functions"]) {
  if (arg.type !== "FunctionExpression" && arg.type !== "ArrowFunctionExpression") return;
  const first = arg.params[0];
  if (first?.type !== "Identifier" || first.typeAnnotation) return;
  const inner = functions.get(arg);
  if (inner?.lookup(first.name) === null) return { inner, first };
  return;
}

function contextualBinding(
  owner: ReturnType<typeof callbackOwner>,
  index: number,
  local: string,
): Binding | undefined {
  if (!owner) return;
  const { path, name, method } = owner;
  return {
    name: local,
    local: true,
    specifier: null,
    callback: { path, name, slot: method + "#" + index },
  };
}

export function sqliteCallbacks(call: Call) {
  const owner = callbackOwner(call);
  for (const [index, arg] of call.node.arguments.entries()) {
    if (arg.type === "SpreadElement") return;
    const param = callbackParameter(arg, call.functions);
    if (!param) continue;
    const name = param.first.name;
    const binding = localParameter(call, index) ?? contextualBinding(owner, index, name);
    if (binding) param.inner.names.set(name, binding);
  }
}
