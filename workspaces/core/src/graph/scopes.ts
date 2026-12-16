import { Visitor, type Program } from "oxc-parser";
import type {
  Function as FunctionNode,
  ArrowFunctionExpression,
  Expression,
  Class,
  ClassBody,
  AssignmentExpression,
  ImportDeclaration,
  ParamPattern,
  TSType,
  VisitorObject,
} from "oxc-parser";
import { bindings as patternNames, exportName, unwrap } from "./typescript.ts";

export type Binding = {
  specifier: string | null;
  name: string;
  typeOnly?: boolean;
  factory?: boolean;
  driver?: Binding;
  workspace?: boolean;
  local?: boolean;
  callable?: boolean;
  dynamic?: boolean;
  members?: Map<string, Binding>;
  open?: boolean;
  unknownCallable?: boolean;
};

export function local(name: string): Binding {
  return { name, specifier: null, local: true };
}

export function functionBinding(name: string, fn: FunctionNode | ArrowFunctionExpression): Binding {
  const body = fn.body;
  const binding: Binding = { ...local(name), callable: true };
  if (!body || fn.generator) return binding;
  let result: Expression | null = body.type === "BlockStatement" ? null : body;
  if (body.type === "BlockStatement") {
    const last = body.body.at(-1);
    if (
      last?.type !== "ReturnStatement" ||
      body.body
        .slice(0, -1)
        .some((s) => s.type !== "VariableDeclaration" && s.type !== "ExpressionStatement")
    )
      return binding;
    result = last.argument;
  }
  if (result) {
    const expr = unwrap(result);
    binding.factory = expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression";
  }
  return binding;
}

export function database(binding?: Binding | null) {
  if (binding?.specifier === null)
    return !binding.local && /^(?:postgres|sql|Bun\.(?:SQL|sql))$/u.test(binding.name);
  if (binding?.specifier === "bun") return /^(?:SQL|sql)$/u.test(binding.name);
  return (
    binding?.specifier &&
    /^(?:bun:sqlite|node:sqlite|better-sqlite3|sqlite3?|pg|mysql2?|postgres|knex)$/u.test(
      binding.specifier,
    )
  );
}

function databaseType(current: Scope, type?: TSType) {
  if (type?.type === "TSUnionType") {
    const values = type.types.filter(
      (t) => t.type !== "TSNullKeyword" && t.type !== "TSUndefinedKeyword",
    );
    if (values.length !== 1) return;
    type = values[0];
  }
  if (type?.type !== "TSTypeReference") return;
  const name = type.typeName;
  if (name.type === "Identifier") return current.lookup(name.name);
  if (name.type !== "TSQualifiedName" || name.left.type !== "Identifier") return;
  const namespace = current.lookup(name.left.name);
  return namespace && { ...namespace, name: name.right.name };
}

function parameter(current: Scope, param: ParamPattern) {
  current.shadow(param);
  if (param.type !== "Identifier") return;
  const type = param.typeAnnotation?.typeAnnotation;
  if (!type || type.type === "TSAnyKeyword" || type.type === "TSUnknownKeyword")
    current.unknownParameters.add(param.name);
  const binding = databaseType(current, type);
  if (binding && database(binding)) current.names.set(param.name, { ...binding, typeOnly: false });
}

type PrivateMember = { keys: number[]; starts: number[]; binding: Binding; written: boolean };

export class Scope {
  readonly privateNames = new Map<string, PrivateMember>();
  privateMember(name: string): PrivateMember | undefined {
    return this.privateNames.get(name) ?? this.parent?.privateMember(name);
  }
  markWritten(left: AssignmentExpression["left"]) {
    if (left.type !== "MemberExpression" || left.property.type !== "PrivateIdentifier") return;
    const field = this.privateMember("#" + left.property.name);
    if (field) field.written = true;
  }
  declarePrivate(body: ClassBody) {
    for (const item of body.body) {
      if (!("key" in item) || item.key.type !== "PrivateIdentifier") continue;
      const name = "#" + item.key.name;
      const binding =
        item.type === "MethodDefinition" && item.kind === "method"
          ? functionBinding(name, item.value)
          : { ...local(name), unknownCallable: true };
      const entry = this.privateNames.getOrInsertComputed(name, () => ({
        keys: [],
        starts: [],
        binding,
        written: false,
      }));
      entry.starts.push(item.start);
      entry.keys.push(item.key.start);
    }
  }
  declaringScope(name: string): Scope | undefined {
    return this.names.has(name) ? this : this.parent?.declaringScope(name);
  }
  readonly aliases = new Map<string, TSType>();
  typeAlias(name: string): TSType | undefined {
    return this.aliases.get(name) ?? this.parent?.typeAlias(name);
  }
  readonly names = new Map<string, Binding | null>();
  readonly unknownParameters = new Set<string>();

  unknownReceiver(name: string): boolean {
    if (this.names.has(name)) return this.unknownParameters.has(name);
    return this.parent?.unknownReceiver(name) ?? true;
  }
  constructor(readonly parent?: Scope) {}

  lookup(name: string): Binding | null | undefined {
    if (this.names.has(name)) return this.names.get(name);
    return this.parent?.lookup(name);
  }

  assign(name: string, binding: Binding | null): void {
    if (this.parent && !this.names.has(name)) return this.parent.assign(name, binding);
    this.names.set(name, binding);
  }

  shadow(pattern: ParamPattern): void {
    if (pattern.type === "RestElement") return this.shadow(pattern.argument);
    if (pattern.type === "TSParameterProperty") return this.shadow(pattern.parameter);
    for (const name of patternNames(pattern)) this.names.set(name, null);
  }
}

function imports(current: Scope, node: ImportDeclaration) {
  for (const spec of node.specifiers) {
    let name = spec.type === "ImportDefaultSpecifier" ? "default" : "*";
    if (spec.type === "ImportSpecifier") name = exportName(spec.imported);
    const typeOnly =
      node.importKind === "type" || ("importKind" in spec && spec.importKind === "type");
    current.names.set(spec.local.name, { specifier: node.source.value, name, typeOnly });
  }
}

function importVisitor(scope: () => Scope): VisitorObject {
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

export function lexicalScopes(onClass?: (node: Class, scope: Scope) => void) {
  const functions = new WeakMap<FunctionNode | ArrowFunctionExpression, Scope>();
  let current = new Scope();
  function enter() {
    current = new Scope(current);
  }
  function exit() {
    if (current.parent) current = current.parent;
  }
  function fn(node: FunctionNode | ArrowFunctionExpression) {
    if (node.type === "FunctionDeclaration" && node.id)
      current.names.set(node.id.name, functionBinding(node.id.name, node));
    enter();
    if (node.id) current.names.set(node.id.name, functionBinding(node.id.name, node));
    functions.set(node, current);
    for (const param of node.params) parameter(current, param);
  }
  function klass(node: Class) {
    if (node.type === "ClassDeclaration" && node.id) current.shadow(node.id);
    enter();
    if (node.id) current.shadow(node.id);
    onClass?.(node, current);
  }
  const visitor: VisitorObject = {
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

export function syntaxScopes(program: Program) {
  const { visitor, scope, fn } = lexicalScopes();
  const root = scope();
  const scopes = new WeakMap<object, Scope>();
  const remember = (node: object) => {
    scopes.set(node, scope());
  };
  function functionScope(node: FunctionNode | ArrowFunctionExpression) {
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
