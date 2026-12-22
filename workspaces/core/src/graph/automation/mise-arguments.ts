import {
  Visitor,
  type CallExpression,
  type Expression,
  type BlockStatement,
  type ConditionalExpression,
  type ArrayExpression,
  type ForOfStatement,
  type Program,
} from "oxc-parser";
import { configRoot, miseFiles } from "./mise-discovery.ts";
import { identifier, literal, method, program as bodyOf } from "./path-filters.ts";
import type { Command } from "./shell-commands.ts";

type Argument = CallExpression["arguments"][number];
function separator(call: CallExpression) {
  const [fn] = call.arguments;
  if (fn?.type !== "ArrowFunctionExpression" || fn.async) return false;
  const [value, index] = fn.params;
  if (value?.type !== "Identifier" || index?.type !== "Identifier") return false;
  let body = fn.body;
  while (body.type === "ParenthesizedExpression") body = body.expression;
  if (body.type !== "ConditionalExpression") return false;
  return separated(body, value.name, index.name);
}
function separated(body: ConditionalExpression, name: string, index: string) {
  if (!identifier({ value: body.test, name: index })) return false;
  const { consequent, alternate } = body;
  if (consequent.type !== "ArrayExpression" || alternate.type !== "ArrayExpression") return false;
  return (
    literal(consequent.elements[0]) === ":::" &&
    [consequent, alternate].every(
      (array, i) =>
        array.elements.length === 2 - i && identifier({ value: array.elements.at(-1), name }),
    )
  );
}

function taskList(node: CallExpression) {
  const [bin, argv] = node.arguments;
  if (literal(bin) !== "mise" || argv?.type !== "ArrayExpression" || argv.elements.length !== 2)
    return;
  const [run, spread] = argv.elements;
  if (literal(run) !== "run" || spread?.type !== "SpreadElement") return;
  return flattened(spread.argument);
}
function flattened(call: Expression) {
  if (call.type !== "CallExpression" || !separator(call)) return;
  const list = method({ value: call, name: "flatMap" });
  if (list?.type === "Identifier") return list;
  return;
}

function matches(test: Expression, name: string) {
  if (test.type !== "BinaryExpression" || test.operator !== "===") return;
  return identifier({ value: test.left, name }) ? literal(test.right) : undefined;
}

function workspaceVariable(loop: ForOfStatement) {
  if (loop.left.type !== "VariableDeclaration" || loop.left.kind !== "const") return;
  const pattern = loop.left.declarations[0]?.id;
  if (pattern?.type !== "ObjectPattern") return;
  const field = pattern.properties.find(
    (p) => p.type === "Property" && identifier({ value: p.key, name: "path" }),
  );
  if (field?.type === "Property" && field.value.type === "Identifier") return field.value.name;
  return;
}

function workspaceTask(task: Expression, name: string) {
  if (task.type === "Literal") return () => literal(task);
  if (task.type !== "ConditionalExpression") return;
  const special = matches(task.test, name);
  if (!special) return;
  return (root: string) => literal(root === special ? task.consequent : task.alternate);
}

function template(value: Argument, name: string) {
  if (value.type !== "TemplateLiteral") return;
  if (value.quasis[0]?.value.cooked !== "//" || !identifier({ value: value.expressions[0], name }))
    return;
  return suffix(value, name);
}
function suffix(value: import("oxc-parser").TemplateLiteral, name: string) {
  const [, middle, end] = value.quasis;
  const second = value.expressions[1];
  const segment = middle?.value.cooked;
  if (!second && segment?.startsWith(":")) return () => segment.slice(1);
  if (second && segment === ":" && end?.value.cooked === "" && value.expressions.length === 2)
    return workspaceTask(second, name);
  return;
}

function excluded(body: BlockStatement, before: number, name: string) {
  const skipped = new Set<string>();
  for (const statement of body.body) {
    if (statement.start >= before) break;
    if (statement.type !== "IfStatement" || statement.consequent.type !== "ContinueStatement")
      continue;
    const path = matches(statement.test, name);
    if (path) skipped.add(path);
  }
  return skipped;
}

function sourceOf(program: Program, expression: Expression) {
  if (expression.type !== "Identifier") return expression;
  for (const statement of program.body) {
    if (statement.type !== "VariableDeclaration" || statement.kind !== "const") continue;
    for (const { id, init } of statement.declarations)
      if (identifier({ value: id, name: expression.name })) return init;
  }
  return;
}

function literalPaths(array: ArrayExpression) {
  const roots = new Set<string>();
  for (const element of array.elements) {
    if (element?.type !== "ObjectExpression") return;
    const prop = element.properties.find(
      (p) => p.type === "Property" && identifier({ value: p.key, name: "path" }),
    );
    const path = prop?.type === "Property" && literal(prop.value);
    if (!path) return;
    roots.add(path);
  }
  return roots;
}

// A changed-workspace filter can select any of the frozen workspace manifests.
// A runtime list with no workspace source cannot establish that bound.
function manifestSelection(program: Program, call: CallExpression) {
  if (call.callee.type !== "Identifier") return false;
  const name = call.callee.name;
  const fn = program.body.find(
    (statement) => statement.type === "FunctionDeclaration" && statement.id?.name === name,
  );
  if (fn?.type !== "FunctionDeclaration") return false;
  let manifestGlob = false;
  new Visitor({
    CallExpression(node) {
      if (!identifier({ name: "globSync", value: node.callee })) return;
      const [argument] = node.arguments;
      const owner = method({ value: argument, name: "map" });
      if (
        owner?.type === "MemberExpression" &&
        identifier({ value: owner.property, name: "workspaces" })
      )
        manifestGlob = true;
    },
  }).visit(bodyOf(fn));
  return manifestGlob;
}
type Inputs = { program: Program; paths: readonly string[] };
function workspacePaths({ program, paths }: Inputs, loop: ForOfStatement) {
  const source = sourceOf(program, loop.right);
  if (source?.type === "ArrayExpression") return literalPaths(source);
  if (source?.type !== "CallExpression" || !manifestSelection(program, source)) return;
  const files = new Set(paths);
  const roots = paths
    .filter((p) => miseFiles.some((file) => p.endsWith("/" + file)))
    .map(configRoot);
  return new Set(roots.filter((root) => root !== "." && files.has(root + "/package.json")));
}

function workspaces(loop: ForOfStatement, value: Argument, inputs: Inputs) {
  const name = workspaceVariable(loop);
  if (!name || loop.body.type !== "BlockStatement") return;
  const task = template(value, name);
  if (!task) return;
  const skipped = excluded(loop.body, value.start, name);
  const roots = workspacePaths(inputs, loop);
  if (!roots) return;
  const selectors = [];
  for (const root of roots) {
    if (skipped.has(root)) continue;
    const selected = task(root);
    if (!selected) return;
    selectors.push("//" + root + ":" + selected);
  }
  return selectors.length ? selectors : undefined;
}

function choicesFor(init: ArrayExpression) {
  const [first] = init.elements;
  if (init.elements.length !== 1 || !first) return;
  const choices =
    first.type === "ConditionalExpression" ? [first.consequent, first.alternate] : [first];
  const names = choices.map(literal);
  if (names.every((n) => n !== undefined)) return names;
  return;
}

function initial(program: Program, name: string) {
  for (const statement of program.body) {
    if (statement.type !== "VariableDeclaration" || statement.kind !== "const") continue;
    for (const { id, init } of statement.declarations) {
      if (!identifier({ value: id, name }) || init?.type !== "ArrayExpression") continue;
      const names = choicesFor(init);
      if (names) return { id, names };
    }
  }
  return;
}

function additions(program: Program, name: string, paths: readonly string[], before: number) {
  const loops: ForOfStatement[] = [];
  const pushes: string[] = [];
  const accepted = new Set<number>();
  const uses: number[] = [];
  new Visitor({
    ForOfStatement(node) {
      loops.push(node);
    },
    "ForOfStatement:exit"() {
      loops.pop();
    },
    Identifier(node) {
      if (node.start < before && node.name === name) uses.push(node.start);
    },
    CallExpression(node) {
      if (node.start >= before) return;
      const obj = method({ value: node, name: "push" });
      if (obj?.type !== "Identifier" || obj.name !== name) return;
      const [arg] = node.arguments;
      if (!arg || node.arguments.length !== 1) return;
      const loop = loops.at(-1);
      const items = loop ? workspaces(loop, arg, { program, paths }) : [literal(arg)];
      if (!items?.every((item) => item !== undefined)) return;
      accepted.add(obj.start);
      pushes.push(...items);
    },
  }).visit(program);
  return { pushes, unknown: uses.filter((i) => !accepted.has(i)) };
}

export function miseArguments(
  program: Program,
  node: CallExpression,
  paths: readonly string[],
  at: Command["at"],
) {
  const list = taskList(node);
  if (!list) return;
  const start = initial(program, list.name);
  if (!start || start.id.start >= node.start) return;
  const { pushes, unknown } = additions(program, list.name, paths, node.start);
  if (unknown.some((i) => i !== start.id.start)) return;
  return start.names.map((first, arm) => ({
    at,
    cwd: ".",
    suppressed: false,
    branches: [{ id: "tasks/" + node.start, arm, selector: "", patterns: [] }],
    argv: ["mise", "run", first, ...pushes.flatMap((task) => [":::", task])],
  }));
}
