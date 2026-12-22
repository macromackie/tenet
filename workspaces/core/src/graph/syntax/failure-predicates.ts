import type * as Oxc from "oxc-parser";
import { lexicalScopes } from "./scope-visitor.ts";
import { local, type Scope, type Binding } from "./scopes.ts";
import { propertyName, objectKey } from "./expression-references.ts";
import { unwrap } from "./typescript-syntax.ts";
import type { Source } from "./source.ts";
import type { Span } from "./file-schema.ts";

type Origin = "failure" | "text" | "regex";
type Owner = { messageSwitches: number };
export type Test = Span & { predicate: string; identity: string };
export type Implementation = Oxc.Function | Oxc.ArrowFunctionExpression;
const conventional = /^(?:err|error|failure|exception)$/iu;

export function failureType(type: Oxc.TSType): boolean {
  if (type.type === "TSUnionType") return type.types.some(failureType);
  if (type.type !== "TSTypeReference") return false;
  const name = type.typeName;
  const id = name.type === "TSQualifiedName" ? name.right : name;
  return id.type === "Identifier" && /(?:Error|Failure|Exception)$/u.test(id.name);
}

export function parameter(param: Oxc.ParamPattern): boolean {
  if (param.type === "AssignmentPattern") return parameter(param.left);
  if (param.type === "TSParameterProperty") return parameter(param.parameter);
  const type = param.typeAnnotation?.typeAnnotation;
  if (type && failureType(type)) return true;
  return (
    param.type === "Identifier" &&
    conventional.test(param.name) &&
    (!type || ["TSUnknownKeyword", "TSAnyKeyword", "TSTypeLiteral"].includes(type.type))
  );
}

function regex(expr: Oxc.Expression) {
  if (expr.type === "Literal" && "regex" in expr) return true;
  if (
    expr.type === "NewExpression" &&
    expr.callee.type === "Identifier" &&
    expr.callee.name === "RegExp"
  )
    return true;
  return false;
}

const textPredicate = /^(?:includes|match|startsWith|endsWith)$/u;
const regexPredicate = /^(?:test|exec)$/u;

class Provenance {
  private origins = new WeakMap<Binding, Origin>();

  bind(scope: Scope, param: Oxc.ParamPattern, origin: Origin): void {
    if (param.type === "AssignmentPattern") return this.bind(scope, param.left, origin);
    if (param.type === "TSParameterProperty") return this.bind(scope, param.parameter, origin);
    if (param.type === "Identifier") {
      const binding = local(param.name);
      scope.names.set(param.name, binding);
      this.origins.set(binding, origin);
    } else if (param.type === "ObjectPattern" && origin === "failure") {
      for (const prop of param.properties) {
        if (prop.type === "Property" && /^(?:message|reason)$/u.test(objectKey(prop) ?? ""))
          this.bind(scope, prop.value, "text");
      }
    }
  }

  origin(node: Oxc.Expression, scope: Scope): Origin | undefined {
    const expr = unwrap(node);
    if (expr.type === "Identifier") {
      const binding = scope.lookup(expr.name);
      if (binding === undefined && conventional.test(expr.name)) return "failure";
      return binding ? this.origins.get(binding) : undefined;
    }
    if (regex(expr)) return "regex";
    if (
      expr.type === "MemberExpression" &&
      /^(?:reason|message)$/u.test(propertyName(expr) ?? "") &&
      this.origin(expr.object, scope) === "failure"
    )
      return "text";
    return undefined;
  }

  variables(node: Oxc.VariableDeclaration, scope: Scope) {
    for (const decl of node.declarations) {
      const origin = node.kind === "const" && decl.init && this.origin(decl.init, scope);
      scope.shadow(decl.id);
      if (origin) this.bind(scope, decl.id, origin);
      else if (decl.id.typeAnnotation && failureType(decl.id.typeAnnotation.typeAnnotation))
        this.bind(scope, decl.id, "failure");
    }
  }

  method(node: Oxc.CallExpression, scope: Scope) {
    const callee = unwrap(node.callee);
    if (callee.type !== "MemberExpression") return;
    const method = propertyName(callee) ?? "";
    const origin = this.origin(callee.object, scope);
    if (origin === "text" && textPredicate.test(method)) return method;
    if (origin !== "regex" || !regexPredicate.test(method)) return;
    const arg = node.arguments[0];
    if (arg && arg.type !== "SpreadElement" && this.origin(arg, scope) === "text") return method;
    return;
  }
}

function string(node: Oxc.Expression) {
  return (
    (node.type === "Literal" && typeof node.value === "string") || node.type === "TemplateLiteral"
  );
}

function predicate(expr: Oxc.Expression, scope: Scope, origins: Provenance) {
  if (expr.type === "CallExpression") return origins.method(expr, scope);
  if (expr.type !== "BinaryExpression" || !/^[!=]==?$/u.test(expr.operator)) return;
  return comparison(expr, scope, origins);
}
function comparison(
  expr: Oxc.BinaryExpression | Oxc.PrivateInExpression,
  scope: Scope,
  origins: Provenance,
) {
  const { left, right } = expr;
  if (left.type === "PrivateIdentifier") return;
  if (left.type === "CallExpression") return origins.method(left, scope);
  if (right.type === "CallExpression") return origins.method(right, scope);
  if (string(right) && origins.origin(left, scope) === "text") return expr.operator;
  if (string(left) && origins.origin(right, scope) === "text") return expr.operator;
  return;
}

export function retryContexts(retries: WeakSet<Implementation>): Oxc.VisitorObject {
  function mark(name: string, expr: Oxc.Expression) {
    if (!/^(?:retry|retryIf|retryWhile|retryUntil|shouldRetry|while|until)$/iu.test(name)) return;
    if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression")
      retries.add(expr);
  }
  return {
    Property(node) {
      if (node.value.type === "FunctionExpression" || node.value.type === "ArrowFunctionExpression")
        mark(objectKey(node) ?? "", node.value);
    },
    VariableDeclarator(node) {
      if (node.id.type === "Identifier" && node.init) mark(node.id.name, node.init);
    },
    CallExpression(node) {
      const callee = unwrap(node.callee);
      const name =
        callee.type === "Identifier"
          ? callee.name
          : callee.type === "MemberExpression"
            ? propertyName(callee)
            : null;
      for (const arg of node.arguments) if (arg.type !== "SpreadElement") mark(name ?? "", arg);
    },
  };
}

export function failureChecks(source: Source) {
  const origins = new Provenance();
  const retries = new WeakSet<Implementation>();
  const scopes = lexicalScopes();
  const { scope, fn, exit } = scopes;
  const visited = new WeakSet<Oxc.Expression>();
  const results = new Map<number, Test>();
  const pending: (() => void)[] = [];
  function test(node: Oxc.Expression, owner?: Owner, discriminant = false): void {
    const expr = unwrap(node);
    if (visited.has(expr)) return;
    visited.add(expr);
    if (expr.type === "UnaryExpression" && expr.operator === "!") return test(expr.argument, owner);
    if (expr.type === "LogicalExpression") {
      test(expr.left, owner);
      return test(expr.right, owner);
    }
    const current = scope();
    pending.push(() => {
      const kind =
        discriminant && origins.origin(expr, current) === "text"
          ? "switch"
          : predicate(expr, current, origins);
      if (!kind || results.has(expr.start)) return;
      results.set(expr.start, {
        ...source.at(expr.start),
        predicate: kind,
        identity: source.occurrence(expr),
      });
      if (owner) owner.messageSwitches++;
    });
  }
  function enter(node: Implementation, owner: Owner) {
    fn(node);
    for (const param of node.params) if (parameter(param)) origins.bind(scope(), param, "failure");
    const retry =
      retries.has(node) || /^(?:shouldRetry|retry|retryIf)$/iu.test(node.id?.name ?? "");
    if (retry && node.body && node.body.type !== "BlockStatement") test(node.body, owner);
    return retry;
  }
  function finish() {
    for (const evaluate of pending) evaluate();
    return [...results.values()];
  }
  const visitor = bindings(scopes, origins, retries);
  return { enter, test, finish, exit, visitor };
}
function bindings(
  { scope, visitor }: ReturnType<typeof lexicalScopes>,
  origins: Provenance,
  retries: WeakSet<Implementation>,
) {
  return {
    ...visitor,
    ...retryContexts(retries),
    VariableDeclaration(node) {
      origins.variables(node, scope());
    },
    CatchClause(node) {
      visitor.CatchClause?.(node);
      if (node.param) origins.bind(scope(), node.param, "failure");
    },
  } satisfies Oxc.VisitorObject;
}

export function decisions(
  test: (node: Oxc.Expression, discriminant?: boolean) => void,
): Oxc.VisitorObject {
  function condition(node: { test: Oxc.Expression | null }) {
    if (node.test) test(node.test);
  }
  return {
    IfStatement: condition,
    ConditionalExpression: condition,
    DoWhileStatement: condition,
    WhileStatement: condition,
    ForStatement: condition,
    SwitchStatement: (node) => test(node.discriminant, true),
    LogicalExpression(node) {
      if (node.operator !== "??") test(node.left);
    },
  };
}

const transforms =
  /^(?:to(?:Locale)?(?:Lower|Upper)Case|trim(?:End|Start|Left|Right)?|slice|substr|substring|replace(?:All)?|normalize|padStart|padEnd|toString)$/u;

export function textMethod(
  node: Oxc.CallExpression,
  resolve: (value: Oxc.Expression) => Oxc.Expression,
) {
  const callee = unwrap(node.callee);
  if (callee.type !== "MemberExpression") return;
  const name = propertyName(callee) ?? "";
  const input = callee.object;
  if (transforms.test(name)) return { name, input, predicate: false };
  if (textPredicate.test(name)) return { name, input, predicate: true };
  const arg = node.arguments[0];
  if (arg && arg.type !== "SpreadElement" && regexPredicate.test(name) && regex(resolve(input)))
    return { name, input: arg, predicate: true };
  return;
}

export function predicates(
  compare: (value: Oxc.Expression, node: Oxc.Expression, kind?: string) => void,
): Oxc.VisitorObject {
  return {
    UnaryExpression(node) {
      if (node.operator === "!") compare(node.argument, node);
    },
    LogicalExpression(node) {
      compare(node.left, node);
      compare(node.right, node);
    },
    ConditionalExpression(node) {
      compare(node.consequent, node);
      compare(node.alternate, node);
    },
    AwaitExpression: (node) => compare(node.argument, node),
    BinaryExpression(node) {
      if (!/^[!=]==?$/u.test(node.operator)) return;
      compare(node.left, node, string(node.right) ? node.operator : undefined);
      compare(node.right, node, string(node.left) ? node.operator : undefined);
    },
  };
}
