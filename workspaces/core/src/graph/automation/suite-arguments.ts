import { Visitor, type ArrayExpression, type CallExpression } from "oxc-parser";
import type { Expression, Function as Fn, Statement, VariableDeclarator } from "oxc-parser";
import { filters, identifier, lambda, literal, method, program, unsorted } from "./path-filters.ts";
import { propertyName } from "../syntax/expression-references.ts";
import { declaration, intactLists, spread } from "./suite-lists.ts";
import { partition } from "./suite-partition.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";

export type Inputs = WeakMap<object, readonly string[]>;
type Group = { key: string; match: (path: string) => boolean };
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
  if (value.type !== "CallExpression" || value.arguments.length) return false;
  const sorted = method({ value, name: "sort" });
  if (sorted?.type !== "ArrayExpression" || sorted.elements.length !== 1) return false;
  const [item] = sorted.elements;
  if (item?.type !== "SpreadElement" || item.argument.type !== "MemberExpression") return false;
  return (
    propertyName(item.argument) === field &&
    identifier({ value: item.argument.object, name: suite })
  );
}

function option(item: ArrayExpression["elements"][number] | undefined) {
  if (item?.type !== "BinaryExpression" || item.operator !== "+") return;
  if (item.right.type !== "Identifier" && item.right.type !== "Literal") return;
  const prefix = literal(item.left);
  if (prefix === "--parallel=" || prefix === "--max-concurrency=") return prefix + "$";
  return;
}

function timeout(value: Expression) {
  if (value.type !== "ArrayExpression" || ![2, 3].includes(value.elements.length)) return;
  const [flag, arg, concurrency] = value.elements;
  if (
    literal(flag) !== "--timeout" ||
    arg?.type !== "CallExpression" ||
    !identifier({ value: arg.callee, name: "String" })
  )
    return;
  if (value.elements.length === 2) return ["--timeout", "$"];
  const extra = option(concurrency);
  if (extra === "--max-concurrency=$") return ["--timeout", "$", extra];
  return;
}

function options(node: CallExpression) {
  const result: string[] = [];
  for (const item of node.arguments) {
    const flag = option(item);
    if (!flag) return;
    result.push(flag);
  }
  return result;
}

function assignment(node: Statement | undefined) {
  if (node?.type !== "ExpressionStatement" || node.expression.type !== "AssignmentExpression")
    return;
  const { operator, left, right } = node.expression;
  if (operator === "=" && left.type === "Identifier") return { name: left.name, value: right };
  return;
}

function assertion(node: Statement) {
  if (node.type !== "ExpressionStatement" || node.expression.type !== "CallExpression")
    return false;
  const { callee, arguments: args } = node.expression;
  const [first] = args;
  return (
    identifier({ value: callee, name: "ok" }) &&
    first?.type === "MemberExpression" &&
    propertyName(first) === "length"
  );
}
function returnedCommand(statements: Statement[]) {
  if (!statements.slice(0, -1).every(assertion)) return false;
  const result = statements.at(-1);
  if (result?.type !== "ReturnStatement") return false;
  const value = result.argument;
  if (value?.type !== "ObjectExpression") return identifier({ value, name: "argv" });
  const keys = value.properties.map(
    (prop) =>
      prop.type === "Property" && prop.shorthand && prop.key.type === "Identifier" && prop.key.name,
  );
  return keys.includes("argv") && keys.lastIndexOf(false) < keys.indexOf("argv");
}

function compiler(statements: Statement[], field: string, suite: string) {
  const index = statements.findIndex((item) => item.type !== "VariableDeclaration");
  const node = statements[index];
  if (node?.type !== "IfStatement" || node.consequent.type !== "BlockStatement") return;
  const { test } = node;
  if (
    test.type !== "BinaryExpression" ||
    test.operator !== "in" ||
    test.left.type === "PrivateIdentifier"
  )
    return;
  if (literal(test.left) !== field || !identifier({ value: test.right, name: suite })) return;
  if (returnedCommand(statements.slice(index + 1))) return node.consequent.body;
  return;
}

function flagsOf(fn: Fn, body: Statement[], name: string, suite: string) {
  const decl = body.map(declaration).find((d) => d?.name === name);
  const flags = decl && timeout(decl.value);
  if (!decl || !flags) return;
  const safe = new WeakSet<object>();
  let valid = true;
  new Visitor({
    CallExpression(node) {
      const object = method({ value: node, name: "push" });
      if (object?.type !== "Identifier" || object.name !== name) return;
      const extra = options(node);
      if (!extra) return;
      safe.add(object);
      flags.push(...extra);
    },
    Identifier(node) {
      if (node.start < decl.value.end && node.name === name) return;
      if ((node.name === name || node.name === suite) && !safe.has(node)) valid = false;
    },
    MemberExpression(node) {
      if (identifier({ value: node.object, name: suite }) && propertyName(node) === "concurrency")
        safe.add(node.object);
    },
    VariableDeclarator({ init, id }) {
      if (id.type === "ObjectPattern" && init && identifier({ value: init, name: suite }))
        safe.add(init);
    },
  }).visit({ ...program(fn), body: body.slice(0, -2) });
  return valid ? flags : undefined;
}

function argumentsArray(body: Statement[], field: string, suite: string) {
  const list = assignment(body.at(-2)) ?? declaration(body.at(-2));
  const argv = assignment(body.at(-1));
  if (!list || argv?.name !== "argv" || argv.value.type !== "ArrayExpression") return;
  if (!selected({ value: list.value, field, suite })) return;
  return { list, array: argv.value };
}
function spreads(array: ArrayExpression, list: string) {
  const args = array.elements;
  const prefix = args.slice(0, -2).map(literal).join(" ");
  if (prefix !== "bun test" && prefix !== "bun --no-env-file test") return;
  const flags = args.at(-2);
  const files = args.at(-1);
  if (flags?.type !== "SpreadElement" || flags.argument.type !== "Identifier") return;
  if (files?.type !== "SpreadElement" || projection(files.argument) !== list) return;
  return { files, flags, name: flags.argument.name };
}

export type Step = { group: Group; fn: Fn; paths: readonly string[]; inputs: Inputs };
export function argumentsOf({ group, fn, paths, inputs }: Step) {
  const [suite] = fn.params;
  if (suite?.type !== "Identifier") return;
  const statements = fn.body?.body ?? [];
  const body = compiler(statements, group.key, suite.name);
  if (!body) return;
  const args = argumentsArray(body, group.key, suite.name);
  if (!args) return;
  const parts = spreads(args.array, args.list.name);
  if (!parts) return;
  const { files, flags, name } = parts;
  const options = flagsOf(fn, body, name, suite.name);
  const members = paths
    .filter(group.match)
    .sort()
    .map((path) => "./" + path);
  if (!options || !members.length) return;
  inputs.set(flags, options);
  inputs.set(files, members);
  return args.array;
}

type Plan = {
  syntax: ScopedProgram;
  fn: Fn;
  source: string;
  variables: Map<string, Expression>;
  collection: string;
  required: string;
  covered: string;
  paths: readonly string[];
};

function selection({ id, init }: VariableDeclarator) {
  if (id.type !== "ObjectPattern" || init?.type !== "CallExpression") return;
  const [field] = id.properties;
  if (field?.type !== "Property" || field.computed || field.key.type !== "Identifier") return;
  const key = field.key.name;
  if (["fast", "pi", "release"].includes(key)) return { field, key, init };
  return;
}

type RootLookup = { syntax: ScopedProgram; id: Expression };
export function rootFunction({ syntax: { scopes }, id }: RootLookup) {
  if (id.type !== "Identifier" || scopes.at(id).declaringScope(id.name) !== scopes.root) return;
  const fn = scopes.root.lookup(id.name)?.callable;
  return fn?.type === "FunctionDeclaration" ? fn : undefined;
}

function scriptList({ value, fast }: { value: Expression; fast: string }) {
  const args = spread(value);
  if (args?.length !== 2 || !args.every((arg) => arg.type === "Identifier")) return;
  const names = new Set(args.map((arg) => arg.name));
  if (names.delete(fast)) return names.values().next().value;
  return;
}

function explicit({ collection, name }: { collection: Expression | undefined; name: string }) {
  if (collection?.type !== "ArrayExpression") return false;
  return collection.elements.some(
    (item) =>
      item?.type === "ObjectExpression" &&
      item.properties.some(
        (prop) =>
          prop.type === "Property" &&
          !prop.computed &&
          identifier({ value: prop.key, name: "files" }) &&
          identifier({ value: prop.value, name }),
      ),
  );
}

function directFilter({ plan, script, fast }: { plan: Plan; script: string; fast: string }) {
  const filter = plan.variables.get(script);
  const target = filter && method({ value: unsorted(filter), name: "filter" });
  return (
    identifier({ value: target, name: plan.source }) &&
    intactLists({ ...plan, names: [script, fast], fast })
  );
}

type Groups = NonNullable<ReturnType<typeof partition>>;
function checkSelection({ plan, fast, groups }: { plan: Plan; fast: string; groups: Groups }) {
  const { variables, source, paths } = plan;
  const value = variables.get(plan.required);
  if (!value) return;
  const script = scriptList({ value, fast });
  if (!script || !explicit({ collection: variables.get(plan.collection), name: script })) return;
  if (!directFilter({ plan, script, fast })) return;
  const predicate = filters({ variables, source, mode: "" }).get(script);
  if (!predicate) return;
  const scripts = paths.filter(predicate);
  const partitioned = new Set([...groups.release, ...groups.pi, ...groups.fast]);
  if (!scripts.length || scripts.some((path) => partitioned.has(path))) return;
  const members = new Set([...groups.fast, ...scripts]);
  return (path: string) => members.has(path);
}

function selections(plan: Plan) {
  return (
    plan.fn.body?.body.flatMap((node) =>
      node.type === "VariableDeclaration" && node.kind === "const"
        ? node.declarations.map(selection).filter((pick) => !!pick)
        : [],
    ) ?? []
  );
}
function partitionFunction({ plan, init }: { plan: Plan; init: CallExpression }) {
  if (init.arguments.length !== 1 || !identifier({ value: init.arguments[0], name: plan.source }))
    return;
  if (!intactLists({ ...plan, names: [plan.required, plan.covered, plan.collection] })) return;
  return rootFunction({ syntax: plan.syntax, id: init.callee });
}
export function suiteSelection(plan: Plan) {
  const picks = selections(plan);
  if (picks.length > 1) return;
  const [pick] = picks;
  if (!pick) return { match: filters({ ...plan, mode: "" }).get(plan.required) };
  const { key, init, field } = pick;
  if (key === "release" || field.value.type !== "Identifier") return;
  const fn = partitionFunction({ plan, init });
  if (!fn) return;
  const groups = partition({ fn, syntax: plan.syntax, paths: plan.paths });
  if (!groups) return;
  const name = field.value.name;
  if (key === "fast")
    return { match: checkSelection({ plan, fast: name, groups }), partition: fn, key };
  if (name !== plan.required) return;
  const members = new Set(groups.pi);
  return { match: (path: string) => members.has(path), partition: fn, key };
}
