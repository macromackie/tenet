import {
  Visitor,
  type Expression,
  type Function as Fn,
  type CallExpression,
  type ArrayExpression,
} from "oxc-parser";
import type { Syntax } from "./typescript-facts.ts";
import { propertyName } from "./references.ts";
import {
  constants,
  program,
  stableInputs,
  planSource,
  identifier,
  filters,
  lambda,
  literal,
  membership,
  method,
} from "./command-paths.ts";

type Functions = Map<string, Fn>;
type Group = NonNullable<ReturnType<typeof membership>>;
type Runner = {
  variables: ReturnType<typeof constants>;
  fn: Fn;
  functions: Functions;
  source: string;
  mode: string;
};
type Inputs = WeakMap<object, readonly string[]>;

function emptyOptions(fn: Fn) {
  const names = new Set<string>();
  new Visitor({
    ReturnStatement({ argument }) {
      if (argument?.type !== "ObjectExpression") return;
      for (const prop of argument.properties) {
        if (prop.type !== "Property" || prop.computed || prop.key.type !== "Identifier") continue;
        if (literal(prop.value) === "") names.add(prop.key.name);
      }
    },
  }).visit(program(fn));
  return names;
}

function inventory({ program, scopes }: Syntax) {
  const functions: Functions = new Map();
  for (const node of program.body) {
    const fn = node.type === "ExportNamedDeclaration" ? node.declaration : node;
    if (fn?.type === "FunctionDeclaration" && fn.id) functions.set(fn.id.name, fn);
  }
  const roots = new Map<Fn, string>();
  const options = new WeakMap<object, Set<string>>();
  const defaults = new Map<Fn, Set<string>>();
  new Visitor({
    VariableDeclarator(node) {
      const { id, init } = node;
      if (
        id.type !== "ObjectPattern" ||
        init?.type !== "CallExpression" ||
        init.callee.type !== "Identifier"
      )
        return;
      const parser = functions.get(init.callee.name);
      if (!parser) return;
      const names = options.getOrInsertComputed(scopes.at(node), () => new Set());
      for (const source of defaults.getOrInsertComputed(parser, emptyOptions))
        if (contains({ id, source })) names.add(source);
    },
    CallExpression(node) {
      if (node.callee.type !== "Identifier") return;
      const fn = functions.get(node.callee.name);
      if (!fn || scopes.at(node.callee).declaringScope(node.callee.name) !== scopes.root) return;
      const mode = planSource({ fn, node, options, scopes });
      if (mode) roots.set(fn, mode);
    },
  }).visit(program);
  return { functions, roots };
}

function selectsAll(fn: Fn) {
  const [list, mode] = fn.params;
  const [branch] = fn.body?.body ?? [];
  if (
    list?.type !== "Identifier" ||
    mode?.type !== "Identifier" ||
    branch?.type !== "SwitchStatement"
  )
    return false;
  if (!identifier({ value: branch.discriminant, name: mode.name })) return false;
  return identityCase({ branch, name: list.name });
}
function identityCase({
  branch,
  name,
}: {
  branch: import("oxc-parser").SwitchStatement;
  name: string;
}) {
  const [first] = branch.cases;
  if (literal(first?.test) !== "") return false;
  const [result] = first?.consequent ?? [];
  return result?.type === "ReturnStatement" && identifier({ value: result.argument, name });
}

function resolveCall({
  functions,
  callee,
}: {
  functions: Functions;
  callee: CallExpression["callee"] | CallExpression["arguments"][number] | undefined;
}) {
  return callee?.type === "Identifier" ? functions.get(callee.name) : undefined;
}
function mapping({ runner, group }: { runner: Runner; group: Group }) {
  const { functions, mode } = runner;
  const expr = group.mapping;
  if (expr.type !== "CallExpression") return;
  const selection = method({ value: expr, name: "map" });
  if (selection?.type !== "CallExpression") return;
  const select = resolveCall({ functions, callee: selection.callee });
  if (!select || !selectsAll(select)) return;
  const [suites, option] = selection.arguments;
  if (
    !identifier({ value: suites, name: group.collection }) ||
    !identifier({ value: option, name: mode })
  )
    return;
  return resolveCall({ functions, callee: expr.arguments[0] });
}

function projection(value: Expression) {
  const source = method({ value, name: "map" });
  const arg = lambda(value);
  if (source?.type !== "Identifier" || arg?.body.type !== "BinaryExpression") return;
  const { left, right, operator } = arg.body;
  if (operator === "+" && literal(left) === "./" && identifier({ value: right, name: arg.name }))
    return source.name;
  return;
}

function selected({ value, field, suite }: { value: Expression; field: string; suite: string }) {
  const sorted = method({ value, name: "sort" });
  if (sorted?.type !== "ArrayExpression" || sorted.elements.length !== 1) return false;
  const [item] = sorted.elements;
  if (item?.type !== "SpreadElement" || item.argument.type !== "MemberExpression") return false;
  return (
    propertyName(item.argument) === field &&
    identifier({ value: item.argument.object, name: suite })
  );
}

function timeout(value: Expression) {
  if (value.type !== "ArrayExpression" || value.elements.length !== 2) return false;
  const [flag, arg] = value.elements;
  return (
    literal(flag) === "--timeout" &&
    arg?.type === "CallExpression" &&
    identifier({ value: arg.callee, name: "String" })
  );
}

function options(node: CallExpression) {
  const result: string[] = [];
  for (const item of node.arguments) {
    if (item.type !== "BinaryExpression" || item.operator !== "+") return;
    const prefix = literal(item.left);
    if (prefix !== "--parallel=" && prefix !== "--max-concurrency=") return;
    result.push(prefix + "$");
  }
  return result;
}

type Step = { group: Group; fn: Fn; paths: readonly string[]; inputs: Inputs };
function argumentsOf({ group, fn, paths, inputs }: Step) {
  const [suite] = fn.params;
  if (suite?.type !== "Identifier" || !fn.body) return;
  const flags = new Map<string, string[]>();
  const lists = new Set<string>();
  const members = paths.filter(group.match).map((p) => "./" + p);
  new Visitor({
    VariableDeclarator({ id, init }) {
      if (id.type === "Identifier" && init && timeout(init)) flags.set(id.name, ["--timeout", "$"]);
    },
    CallExpression(node) {
      if (node.callee.type !== "MemberExpression" || node.callee.object.type !== "Identifier")
        return;
      const name = node.callee.object.name;
      if (propertyName(node.callee) !== "map") lists.delete(name);
      const prior = flags.get(name);
      if (!prior) return;
      const extra = propertyName(node.callee) === "push" && options(node);
      if (extra) prior.push(...extra);
      else flags.delete(name);
    },
    AssignmentExpression({ left, right }) {
      if (left.type !== "Identifier") return;
      flags.delete(left.name);
      lists.delete(left.name);
      if (selected({ value: right, field: group.key, suite: suite.name })) lists.add(left.name);
    },
    SpreadElement(node) {
      const expr = node.argument;
      const value = expr.type === "Identifier" && flags.get(expr.name);
      if (value) inputs.set(node, [...value]);
      const source = projection(expr);
      if (source && lists.has(source) && members.length) inputs.set(node, members);
    },
  }).visit(program(fn));
}

function sourceField({ runner, group }: { runner: Runner; group: Group }) {
  const init = runner.variables.get(group.collection);
  if (init?.type !== "CallExpression" || init.callee.type !== "Identifier") return;
  const [arg] = init.arguments;
  if (arg?.type !== "ObjectExpression") return;
  if (contains({ id: arg, source: runner.source })) return runner.functions.get(init.callee.name);
  return;
}
function contains({
  id,
  source,
}: {
  id: import("oxc-parser").ObjectExpression | import("oxc-parser").BindingPattern;
  source: string;
}) {
  if (id.type !== "ObjectPattern" && id.type !== "ObjectExpression") return false;
  return id.properties.some(
    (p) => p.type === "Property" && p.shorthand && identifier({ value: p.value, name: source }),
  );
}
function sourceName({ fn, source }: Pick<Runner, "fn" | "source">) {
  const [param] = fn.params;
  if (param?.type !== "Identifier" || !fn.body) return;
  for (const node of fn.body.body) {
    if (node.type !== "VariableDeclaration" || node.kind !== "const") continue;
    for (const { id, init } of node.declarations) {
      if (!identifier({ value: init, name: param.name })) continue;
      if (contains({ id, source })) return source;
    }
  }
  return;
}

type Expansion = { syntax: Syntax; paths: readonly string[] };
function workflows({ fn, runner, inputs, paths }: Omit<Step, "group"> & { runner: Runner }) {
  const source = sourceName({ fn, source: runner.source });
  if (!source || !fn.body || !stableInputs(fn)) return;
  const tests = filters({ variables: constants(fn), source, mode: "" });
  new Visitor({
    SpreadElement(node) {
      if (node.argument.type !== "Identifier") return;
      const test = tests.get(node.argument.name);
      const matches = test && paths.filter(test);
      if (matches?.length) inputs.set(node, matches);
    },
  }).visit(program(fn));
}

// The equality assertion proves the union, never the contents of a single shard.
// Expand only the default branch that maps the whole checked collection.
export function commandInputs({ syntax, paths }: Expansion) {
  const inputs: Inputs = new WeakMap();
  const { functions, roots } = inventory(syntax);
  for (const [fn, mode] of roots) {
    const [input] = fn.params;
    if (input?.type !== "Identifier") continue;
    const runner = { fn, variables: constants(fn), functions, source: input.name, mode };
    const group = membership({ ...runner, syntax });
    if (!group) continue;
    const step = mapping({ runner, group });
    if (!step) continue;
    argumentsOf({ group, fn: step, paths, inputs });
    const list = sourceField({ runner, group });
    if (list) workflows({ fn: list, runner, paths, inputs });
  }
  return (item: ArrayExpression["elements"][number]) => item && inputs.get(item);
}
