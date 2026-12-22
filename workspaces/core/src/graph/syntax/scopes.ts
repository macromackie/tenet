import type * as Oxc from "oxc-parser";
import { bindings as patternNames } from "./ts-declarations.ts";
import { unwrap } from "./unwrap.ts";

export type Binding = {
  specifier: string | null;
  name: string;
  typeOnly?: boolean;
  factory?: boolean;
  driver?: Binding;
  instance?: Binding;
  callback?: { path: string; name: string; slot: string };
  workspace?: boolean;
  local?: boolean;
  callable?: Oxc.Function | Oxc.ArrowFunctionExpression;
  dynamic?: boolean;
  scalar?: { key?: string | number };
  scalarElements?: boolean;
  index?: { start: number; receiver: Binding | null | undefined; projected?: boolean };
  members?: Map<string, Binding>;
  open?: boolean;
  unknownCallable?: boolean;
};

export function local(name: string): Binding {
  return { name, specifier: null, local: true };
}

export function functionBinding(
  name: string,
  fn: Oxc.Function | Oxc.ArrowFunctionExpression,
): Binding {
  const body = fn.body;
  const binding: Binding = { ...local(name), callable: fn };
  if (!body || fn.generator) return binding;
  let result: Oxc.Expression | null = body.type === "BlockStatement" ? null : body;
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

export function databaseType(current: Scope, type?: Oxc.TSType) {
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

function readonlyScalars(type?: Oxc.TSType) {
  if (type?.type !== "TSTypeOperator" || type.operator !== "readonly") return false;
  const array = type.typeAnnotation;
  if (array.type !== "TSArrayType") return false;
  const element = array.elementType.type;
  return (
    element === "TSStringKeyword" ||
    element === "TSNumberKeyword" ||
    element === "TSBooleanKeyword" ||
    element === "TSBigIntKeyword"
  );
}

type PrivateMember = { keys: number[]; starts: number[]; binding: Binding; written: boolean };

export class Scope {
  readonly privateNames = new Map<string, PrivateMember>();
  privateMember(name: string): PrivateMember | undefined {
    return this.privateNames.get(name) ?? this.parent?.privateMember(name);
  }
  markWritten(left: Oxc.AssignmentExpression["left"]) {
    if (left.type !== "MemberExpression" || left.property.type !== "PrivateIdentifier") return;
    const field = this.privateMember("#" + left.property.name);
    if (field) field.written = true;
  }
  declarePrivate(body: Oxc.ClassBody) {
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
  readonly aliases = new Map<string, Oxc.TSType>();
  typeAlias(name: string): Oxc.TSType | undefined {
    return this.aliases.get(name) ?? this.parent?.typeAlias(name);
  }
  readonly names = new Map<string, Binding | null>();
  parameters?: readonly Oxc.ParamPattern[];
  readonly usedBeforeBinding = new Map<string, boolean>();
  constructor(readonly parent?: Scope) {}

  bindParameters(params: readonly Oxc.ParamPattern[]) {
    this.parameters = params;
    for (const param of params) {
      this.shadow(param);
      if (param.type !== "Identifier") continue;
      const type = param.typeAnnotation?.typeAnnotation;
      const binding = databaseType(this, type);
      if (binding && database(binding)) this.names.set(param.name, { ...binding, typeOnly: false });
      else if (readonlyScalars(type))
        this.names.set(param.name, { ...local(param.name), scalarElements: true });
    }
  }

  noteCallback(expression: Oxc.Expression, callbacks: WeakSet<Oxc.ParamPattern>) {
    const target = unwrap(expression);
    if (target.type !== "Identifier") return;
    const parameters = this.declaringScope(target.name)?.parameters;
    const param = parameters?.find((p) => p.type === "Identifier" && p.name === target.name);
    if (param) callbacks.add(param);
  }

  noteUse(expr: Oxc.Expression, callable: boolean) {
    if (expr.type !== "Identifier") return;
    const owner = this.declaringScope(expr.name);
    if (owner?.names.get(expr.name) === null && !owner.usedBeforeBinding.get(expr.name))
      owner.usedBeforeBinding.set(expr.name, callable);
  }

  lookup(name: string): Binding | null | undefined {
    if (this.names.has(name)) return this.names.get(name);
    return this.parent?.lookup(name);
  }

  assign(name: string, binding: Binding | null): void {
    if (this.parent && !this.names.has(name)) return this.parent.assign(name, binding);
    this.names.set(name, binding);
  }

  shadow(pattern: Oxc.ParamPattern): void {
    if (pattern.type === "RestElement") return this.shadow(pattern.argument);
    if (pattern.type === "TSParameterProperty") return this.shadow(pattern.parameter);
    for (const name of patternNames(pattern)) this.names.set(name, null);
  }
}
