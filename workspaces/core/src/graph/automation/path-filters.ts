import { directConstants } from "../syntax/ast-scan.ts";
import { Visitor, type Expression, type CallExpression, type Function as Fn } from "oxc-parser";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import { propertyName } from "../syntax/expression-references.ts";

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
  if (item?.type === "Identifier" && fn.params.length === 1)
    return { name: item.name, body: groupedExpression(fn.body) };
  return;
}

function groupedExpression(body: Expression) {
  while (body.type === "ParenthesizedExpression") body = body.expression;
  return body;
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
  return directConstants(fn.body?.body ?? []);
}

export function stableInputs(fn: Fn) {
  let stable = true;
  function mutated() {
    stable = false;
  }
  new Visitor({
    AssignmentExpression: mutated,
    UpdateExpression: mutated,
    UnaryExpression(node) {
      if (node.operator === "delete") mutated();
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

export function unsorted(value: Expression) {
  if (value.type !== "CallExpression" || value.arguments.length) return value;
  return method({ value, name: "sort" }) ?? value;
}

export type FilterPlan = { variables: ReturnType<typeof constants>; source: string; mode: string };
export function filters({ variables, source, mode }: FilterPlan) {
  const tests = new Map<string, Match>();
  tests.set(source, () => true);
  for (const [key, value] of variables) {
    const expr = unsorted(value);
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

function defaultMode(param: Fn["params"][number]) {
  return param.type === "AssignmentPattern" && literal(param.right) === "";
}

type PlanCall = {
  fn: Fn;
  node: CallExpression;
  options: WeakMap<object, Set<string>>;
  scopes: ScopedProgram["scopes"];
};
export function planSource({ fn, node, options, scopes }: PlanCall) {
  const [first] = node.arguments;
  if (first?.type !== "CallExpression") return;
  if (!method({ value: first, name: "glob" })) return;
  if (literal(first.arguments[0]) !== "**/*" || first.arguments.length !== 1) return;
  const index = fn.params.findIndex(defaultMode);
  if (index === -1) return;
  return selectedMode({ fn, node, options, scopes }, index);
}
function selectedMode({ fn, node, options, scopes }: PlanCall, index: number) {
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
  const { start, end } = fn;
  return { type: "Program", sourceType: "module", hashbang: null, body: [fn], start, end };
}
