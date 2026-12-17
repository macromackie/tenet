import { unwrap } from "./typescript.ts";
import { Visitor, type Expression, type CallExpression, type Function as Fn } from "oxc-parser";
import type { Syntax } from "./typescript-facts.ts";
import { propertyName } from "./references.ts";

type Argument = CallExpression["arguments"][number] | null | undefined;

export function literal(value: Argument) {
  return value?.type === "Literal" && typeof value.value === "string" ? value.value : undefined;
}

export function method({ value, name }: { value: Argument; name: string }) {
  if (value?.type !== "CallExpression" || value.callee.type !== "MemberExpression") return;
  if (propertyName(value.callee) === name) return value.callee.object;
  return;
}

// Only anchored path expressions with literal alternatives and simple character classes.
// Never run arbitrary project patterns or callbacks on the host.
function pathPattern(node: Expression) {
  if (node.type !== "Literal" || !(node.value instanceof RegExp)) return;
  const { source, flags } = node.value;
  if (flags !== "u" || source.length > 160 || !source.startsWith("^") || !source.endsWith("$"))
    return;
  if (!bounded(source)) return;
  const atoms = source
    .slice(1, -1)
    .replaceAll("\\/", "/")
    .replaceAll("\\.", "_")
    .replace(/\[\^\/\]\+/gu, "D")
    .replace(/\[[a-z._-]+\]\??/gu, "C")
    .replace(/\(\?:[\w/-]+(?:\|[\w/-]+)+\)/gu, "G");
  if (/^[\w/-]+(?:\.\*[\w/-]+)?$/u.test(atoms.replace(/[a-z]\?/gu, "c"))) return node.value;
  return;
}
function bounded(source: string) {
  return (source.match(/\?/gu)?.length ?? 0) <= 6 && (source.match(/\+/gu)?.length ?? 0) <= 1;
}
export function lambda(value: Expression) {
  if (value.type !== "CallExpression" || value.arguments.length !== 1) return;
  const [fn] = value.arguments;
  if (fn?.type !== "ArrowFunctionExpression" || fn.async || fn.body.type === "BlockStatement")
    return;
  const [item] = fn.params;
  if (item?.type === "Identifier") return { name: item.name, body: unwrap(fn.body) };
  return;
}

type Predicate = { body: Expression; name: string; mode: string };
type Match = (path: string) => boolean;
function predicate(input: Predicate): Match | undefined {
  const { body } = input;
  if (body.type === "LogicalExpression" && body.operator === "||") {
    const left = predicate({ ...input, body: body.left });
    const right = predicate({ ...input, body: body.right });
    if (left && right) return (path) => left(path) || right(path);
  }
  if (body.type === "BinaryExpression") return compare(input);
  if (body.type === "UnaryExpression" && body.operator === "!") {
    const test = predicate({ ...input, body: body.argument });
    if (test) return (path) => !test(path);
  }
  return pathTest(input);
}

function compare({ body, mode }: Predicate): Match | undefined {
  if (
    body.type !== "BinaryExpression" ||
    body.operator !== "===" ||
    !identifier({ value: body.left, name: mode })
  )
    return;
  const value = literal(body.right);
  if (value !== undefined) return () => value === "";
  return;
}
function pathTest({ body, name }: Predicate): Match | undefined {
  if (body.type !== "CallExpression" || body.arguments.length !== 1) return;
  const [arg] = body.arguments;
  const pattern = method({ value: body, name: "test" });
  if (pattern && identifier({ value: arg, name })) {
    const re = pathPattern(pattern);
    if (re) return (path) => re.test(path);
  }
  const text = literal(arg);
  if (text === undefined) return;
  const callee = body.callee;
  if (callee.type !== "MemberExpression" || !identifier({ value: callee.object, name })) return;
  return prefixOrSuffix({ key: propertyName(callee), text });
}
function prefixOrSuffix({ key, text }: { key: string | null; text: string }): Match | undefined {
  if (key === "startsWith") return (path) => path.startsWith(text);
  if (key === "endsWith") return (path) => path.endsWith(text);
  return;
}
export function identifier({
  value,
  name,
}: {
  value: Argument | import("oxc-parser").BindingPattern | import("oxc-parser").PrivateIdentifier;
  name: string;
}) {
  return value?.type === "Identifier" && value.name === name;
}
export function constants(fn: Fn) {
  const result = new Map<string, Expression>();
  for (const node of fn.body?.body ?? []) {
    if (node.type !== "VariableDeclaration" || node.kind !== "const") continue;
    for (const { id, init } of node.declarations)
      if (id.type === "Identifier" && init) result.set(id.name, init);
  }
  return result;
}

// Mutating a list after the equality assertion invalidates the union.
// Only a direct return of the mapped collection proves complete selection.
function returnedPlan({ fn, variables }: Plan) {
  const result = fn.body?.body.at(-1);
  if (result?.type !== "ReturnStatement" || result.argument?.type !== "Identifier") return;
  if (stableInputs(fn)) return variables.get(result.argument.name);
  return;
}

export function stableInputs(fn: Fn) {
  let stable = true;
  new Visitor({
    AssignmentExpression() {
      stable = false;
    },
    CallExpression({ callee }) {
      if (callee.type !== "MemberExpression") return;
      const name = propertyName(callee);
      if (!name || /^(?:splice|push|shift|pop|unshift|fill|copyWithin)$/u.test(name))
        stable = false;
    },
  }).visit(program(fn));
  return stable;
}

type FilterPlan = { variables: ReturnType<typeof constants>; source: string; mode: string };
export function filters({ variables, source, mode }: FilterPlan) {
  const tests = new Map<string, Match>();
  tests.set(source, () => true);
  for (const [key, expr] of variables) {
    const input = method({ value: expr, name: "filter" });
    if (input?.type !== "Identifier") continue;
    const prior = tests.get(input.name);
    const arg = lambda(expr);
    if (!prior || !arg) continue;
    const match = predicate({ ...arg, mode });
    if (match) tests.set(key, (path) => prior(path) && match(path));
  }
  return tests;
}

function field(expr: Expression) {
  const arg = lambda(expr);
  if (arg?.body.type !== "ConditionalExpression") return;
  const { alternate } = arg.body;
  if (alternate.type !== "ArrayExpression" || alternate.elements.length) return;
  return memberKey({ expr: arg.body, name: arg.name });
}
function memberKey({
  expr: { test, consequent },
  name,
}: {
  expr: import("oxc-parser").ConditionalExpression;
  name: string;
}) {
  if (
    test.type !== "BinaryExpression" ||
    test.operator !== "in" ||
    test.left.type === "PrivateIdentifier"
  )
    return;
  if (!identifier({ value: test.right, name })) return;

  if (consequent.type !== "MemberExpression" || !identifier({ value: consequent.object, name }))
    return;
  const key = literal(test.left);
  if (key === propertyName(consequent)) return key;
  return;
}

function checked({ call, syntax }: { call: CallExpression; syntax: Syntax }) {
  const { callee } = call;
  if (callee.type !== "Identifier") return;
  const ref = syntax.scopes.at(callee).lookup(callee.name);
  if (ref?.specifier !== "node:assert" || ref.name !== "deepStrictEqual") return;
  const [left, right] = call.arguments;
  const source = method({ value: left, name: "sort" });
  if (source?.type !== "Identifier" || right?.type !== "Identifier") return;
  return { source: source.name, required: right.name };
}

type Plan = FilterPlan & { syntax: Syntax; fn: Fn };
function guardOf(plan: Plan) {
  const { syntax, fn, variables } = plan;
  for (const node of fn.body?.body ?? []) {
    if (node.type !== "ExpressionStatement" || node.expression.type !== "CallExpression") continue;
    const guard = checked({ call: node.expression, syntax });
    if (!guard) continue;
    const expr = variables.get(guard.source);
    if (expr) return { expr, required: guard.required, at: node.end };
  }
  return;
}
export function membership(plan: Plan) {
  const guard = guardOf(plan);
  if (!guard) return;
  const { expr } = guard;
  const collection = method({ value: expr, name: "flatMap" });
  if (collection?.type !== "Identifier") return;
  const key = field(expr);
  const match = filters(plan).get(guard.required);
  const mapping = returnedPlan(plan);
  if (key && match && mapping && mapping.start >= guard.at)
    return { match, key, collection: collection.name, mapping };
  return;
}

function defaultMode(param: Fn["params"][number]) {
  return param.type === "AssignmentPattern" && literal(param.right) === "";
}

type PlanCall = {
  fn: Fn;
  node: CallExpression;
  options: WeakMap<object, Set<string>>;
  scopes: Syntax["scopes"];
};
export function planSource({ fn, node, options, scopes }: PlanCall) {
  const [first] = node.arguments;
  if (first?.type !== "CallExpression" || !method({ value: first, name: "glob" })) return;
  if (literal(first.arguments[0]) !== "**/*" || first.arguments.length !== 1) return;
  const index = fn.params.findIndex(defaultMode);
  const mode = fn.params[index];
  if (mode?.type !== "AssignmentPattern" || mode.left.type !== "Identifier") return;
  const value = node.arguments[index];
  if (allowedOption({ value, options, scopes })) return mode.left.name;
  return;
}

// A CLI can forward a destructured option from a parser that offers the
// default branch. A literal shard or an arbitrary expression cannot prove it.
type Option = Pick<PlanCall, "options" | "scopes"> & { value: Argument };
function allowedOption({ value, options, scopes }: Option) {
  if (!value || literal(value) === "") return true;
  if (value.type !== "Identifier") return false;
  const scope = scopes.at(value).declaringScope(value.name);
  return scope && options.get(scope)?.has(value.name);
}
export function program(fn: Fn): import("oxc-parser").Program {
  return {
    type: "Program",
    sourceType: "module",
    hashbang: null,
    body: [fn],
    start: fn.start,
    end: fn.end,
  };
}
