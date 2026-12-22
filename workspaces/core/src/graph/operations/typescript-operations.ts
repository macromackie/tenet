import { sqliteMethods, sqliteCallbacks } from "./sqlite-callbacks.ts";
import { databaseType } from "../syntax/scopes.ts";
import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import { lexicalScopes } from "../syntax/scope-visitor.ts";
import type { Binding, Scope } from "../syntax/scopes.ts";
import { propertyName, reference, valueBinding } from "../syntax/expression-references.ts";
import { invocation, passed, superclass, transaction } from "./invocations.ts";
import { exportsOf, commonJs } from "./export-origins.ts";
import { alias } from "./variable-bindings.ts";
import type { Operations } from "./operation-log.ts";

function exportPath(left: Oxc.MemberExpression, scope: Scope) {
  const path = reference(left, scope)?.callee;
  const root = path?.split(".")[0];
  if (
    root &&
    scope.lookup(root) === undefined &&
    path &&
    /^(?:module\.exports|exports)(?:\.|$)/u.test(path)
  )
    return path;
  return;
}

function assignment(
  log: Operations,
  scope: Scope,
  node: Oxc.AssignmentExpression,
  direct: boolean,
) {
  const left = node.left;
  if (left.type === "Identifier") {
    scope.assign(left.name, valueBinding(node.right, scope, left.name));
    return;
  }
  if (left.type !== "MemberExpression") return;
  const path = exportPath(left, scope);
  if (path) return commonJs(log, scope, node, path, direct);
  const object = reference(left.object, scope)?.binding;
  if (log.isImportedJson(object)) log.source.gap(left.start, "mutation of imported JSON");
  if (object) assignProperty(object, left, node.right, scope);
}

function assignProperty(
  object: Binding,
  left: Oxc.MemberExpression,
  right: Oxc.Expression,
  scope: Scope,
) {
  if (!object.members) return;
  const key = propertyName(left);
  const value = valueBinding(right, scope, key ?? "<computed>");
  if (key && value) object.members.set(key, value);
  else object.open = true;
}

function privateFields(body: Oxc.ClassBody, scope: Scope) {
  for (const item of body.body) {
    if (item.type !== "PropertyDefinition" || item.key.type !== "PrivateIdentifier") continue;
    const name = "#" + item.key.name;
    const field = scope.privateMember(name);
    if (!field) continue;
    const instance = databaseType(scope, item.typeAnnotation?.typeAnnotation);
    if (instance?.workspace) field.binding.instance = instance;
    if (!item.value) continue;
    const binding = valueBinding(item.value, scope, name);
    if (binding) field.binding = binding;
  }
}

function callSites(
  log: Operations,
  scopes: ReturnType<typeof lexicalScopes>,
  calls: (() => void)[],
): Oxc.VisitorObject {
  function returned(expression: Oxc.Expression) {
    const current = scopes.scope();
    calls.push(() => passed(log, current, expression));
  }
  function collect(node: Oxc.CallExpression | Oxc.NewExpression | Oxc.TaggedTemplateExpression) {
    const current = scopes.scope();
    const target = node.type === "TaggedTemplateExpression" ? node.tag : node.callee;
    current.noteCallback(target, log.callbacks);
    calls.push(() => invocation(log, current, node));
    if (node.type === "CallExpression")
      calls.push(() => {
        transaction(node, current, scopes.functions);
        sqliteCallbacks({ log, node, scope: current, functions: scopes.functions });
      });
  }
  return {
    CallExpression: collect,
    NewExpression: collect,
    TaggedTemplateExpression: collect,
    ArrowFunctionExpression(node) {
      scopes.fn(node);
      if (node.body.type !== "BlockStatement") returned(node.body);
    },
    ReturnStatement(node) {
      if (node.argument) returned(node.argument);
    },
  };
}

export function typescriptOperations(log: Operations, program: Oxc.Program) {
  const direct = new Set(
    program.body.flatMap((n) => (n.type === "ExpressionStatement" ? [n.expression] : [])),
  );
  const calls: (() => void)[] = [];
  const scopes = lexicalScopes((node, current) => {
    calls.push(() => {
      superclass(log, current, node);
      if (node.type === "ClassDeclaration" && node.id && current.parent === scopes.scope())
        log.sqlite.set(node.id.name, sqliteMethods(node, current));
    });
  });
  const { visitor, scope } = scopes;
  new Visitor({
    ...visitor,
    ...callSites(log, scopes, calls),
    ClassBody(node) {
      visitor.ClassBody?.(node);
      const current = scope();
      calls.push(() => privateFields(node, current));
    },
    VariableDeclarator(node) {
      const current = scope();
      current.shadow(node.id);
      calls.push(() => alias(log, node, current));
    },
    AssignmentExpression(node) {
      const current = scope();
      current.markWritten(node.left);
      calls.push(() => assignment(log, current, node, direct.has(node)));
    },
    MemberExpression(node) {
      const key = node.property;
      if (key.type === "PrivateIdentifier" && !scope().privateMember("#" + key.name))
        log.source.gap(node.start, "undeclared private member #" + key.name);
    },
    ImportExpression(node) {
      calls.push(() => log.invoke(node.start, "import"));
    },
  }).visit(program);
  log.markWorkspaceImports(scope());
  // Declarations below a call can shadow an outer binding throughout the block.
  for (const call of calls) call();
  exportsOf(log, scope(), program);
}
