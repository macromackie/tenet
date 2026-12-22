import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import type { Source } from "./source.ts";
import { exportName } from "./ts-declarations.ts";
import { local, functionBinding, Scope } from "./scopes.ts";

export type ScopedProgram = {
  program: Oxc.Program;
  source: Source;
  scopes: ReturnType<typeof syntaxScopes>;
};

function imports(current: Scope, node: Oxc.ImportDeclaration) {
  const text = node.attributes.some(
    (a) => a.key.type === "Identifier" && a.key.name === "type" && a.value.value === "text",
  );
  for (const spec of node.specifiers) {
    if (text && node.importKind !== "type" && spec.type === "ImportDefaultSpecifier") {
      current.names.set(spec.local.name, { ...local(spec.local.name), scalar: {} });
      continue;
    }
    let name = spec.type === "ImportDefaultSpecifier" ? "default" : "*";
    if (spec.type === "ImportSpecifier") name = exportName(spec.imported);
    const typeOnly =
      node.importKind === "type" || ("importKind" in spec && spec.importKind === "type");
    current.names.set(spec.local.name, { specifier: node.source.value, name, typeOnly });
  }
}

function importVisitor(scope: () => Scope): Oxc.VisitorObject {
  return {
    TSImportEqualsDeclaration(node) {
      if (node.moduleReference.type === "TSExternalModuleReference")
        scope().names.set(node.id.name, {
          specifier: node.moduleReference.expression.value,
          name: "*",
          typeOnly: node.importKind === "type",
        });
    },
    ImportDeclaration(node) {
      imports(scope(), node);
    },
  };
}

export function lexicalScopes(onClass?: (node: Oxc.Class, scope: Scope) => void) {
  const functions = new WeakMap<Oxc.Function | Oxc.ArrowFunctionExpression, Scope>();
  let current = new Scope();
  function enter() {
    current = new Scope(current);
  }
  function exit() {
    if (current.parent) current = current.parent;
  }
  function fn(node: Oxc.Function | Oxc.ArrowFunctionExpression) {
    if (node.type === "FunctionDeclaration" && node.id)
      current.names.set(node.id.name, functionBinding(node.id.name, node));
    enter();
    if (node.id) current.names.set(node.id.name, functionBinding(node.id.name, node));
    functions.set(node, current);
    current.bindParameters(node.params);
  }
  function klass(node: Oxc.Class) {
    if (node.type === "ClassDeclaration" && node.id) current.shadow(node.id);
    enter();
    if (node.id) current.shadow(node.id);
    onClass?.(node, current);
  }
  const visitor: Oxc.VisitorObject = {
    ClassBody(node) {
      enter();
      current.declarePrivate(node);
    },
    "ClassBody:exit": exit,
    ClassDeclaration: klass,
    "ClassDeclaration:exit": exit,
    ClassExpression: klass,
    "ClassExpression:exit": exit,
    FunctionDeclaration: fn,
    "FunctionDeclaration:exit": exit,
    FunctionExpression: fn,
    "FunctionExpression:exit": exit,
    ArrowFunctionExpression: fn,
    "ArrowFunctionExpression:exit": exit,
    BlockStatement: enter,
    "BlockStatement:exit": exit,
    CatchClause(node) {
      enter();
      if (node.param) current.shadow(node.param);
    },
    "CatchClause:exit": exit,
    ...importVisitor(() => current),
  };
  return { visitor, functions, fn, exit, scope: () => current };
}

const scopesByProgram = new WeakMap<Oxc.Program, ReturnType<typeof freshScopes>>();
export function syntaxScopes(program: Oxc.Program) {
  return scopesByProgram.getOrInsertComputed(program, freshScopes);
}
export function freshScopes(program: Oxc.Program) {
  const { visitor, scope, fn } = lexicalScopes();
  const root = scope();
  const scopes = new WeakMap<object, Scope>();
  const remember = (node: object) => {
    scopes.set(node, scope());
  };
  function functionScope(node: Oxc.Function | Oxc.ArrowFunctionExpression) {
    fn(node);
    remember(node);
  }
  new Visitor({
    ...visitor,
    FunctionDeclaration: functionScope,
    FunctionExpression: functionScope,
    ArrowFunctionExpression: functionScope,
    PropertyDefinition: remember,
    AssignmentExpression: remember,
    Identifier: remember,
    JSXIdentifier: remember,
    VariableDeclarator(node) {
      remember(node);
      scope().shadow(node.id);
    },
    TSTypeAliasDeclaration(node) {
      scope().aliases.set(node.id.name, node.typeAnnotation);
    },
  }).visit(program);
  return { root, at: (node: object) => scopes.get(node) ?? root };
}
