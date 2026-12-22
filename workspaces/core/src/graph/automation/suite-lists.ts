import { directConstants } from "../syntax/ast-scan.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import { Visitor, type Expression, type Function as Fn, type Statement } from "oxc-parser";
import { checked } from "./suite-membership.ts";
import { program, identifier, lambda, literal, method, unsorted } from "./path-filters.ts";

type Lists = Map<string, readonly string[]>;
type Values = Map<string, Expression>;
function stringValue(node: Expression, values: Values) {
  return literal(node.type === "Identifier" ? values.get(node.name) : node);
}

function returns(node: Statement | undefined, name: string) {
  return node?.type === "ReturnStatement" && identifier({ value: node.argument, name });
}
function prefixOf(take: Fn, values: Values) {
  const [names] = take.params;
  const body = take.body?.body;
  if (names?.type !== "Identifier" || body?.length !== 3) return;
  const decl = declaration(body[0]);
  if (!decl || !returns(body[2], decl.name)) return;
  if (!identifier({ value: method({ value: decl.value, name: "map" }), name: names.name })) return;
  return prefix(decl.value, values);
}
function prefix(value: Expression, values: Values) {
  const map = lambda(value);
  if (map?.body.type !== "BinaryExpression" || map.body.operator !== "+") return;
  if (identifier({ value: map.body.right, name: map.name }))
    return stringValue(map.body.left, values);
  return;
}

function takeFiles(value: Expression, take: Fn, values: Values) {
  if (
    value.type !== "CallExpression" ||
    !take.id ||
    !identifier({ value: value.callee, name: take.id.name })
  )
    return;
  const [arg] = value.arguments;
  const names = arg?.type === "Identifier" ? values.get(arg.name) : undefined;
  if (names?.type !== "ArrayExpression") return;
  const base = prefixOf(take, values);
  if (base === undefined) return;
  return prefixed(names, base);
}
function prefixed(names: import("oxc-parser").ArrayExpression, base: string) {
  const files = names.elements.map(literal);
  if (files.every((file) => file !== undefined)) return files.map((file) => base + file);
  return;
}

function filtered(value: Expression, values: Values, remaining: Set<string>, name: string) {
  const input = method({ value, name: "filter" });
  const arg = lambda(value);
  if (input?.type !== "ArrayExpression" || input.elements.length !== 1 || !arg) return;
  const [item] = input.elements;
  if (item?.type !== "SpreadElement" || !identifier({ value: item.argument, name })) return;
  return startsWith(arg, values, remaining);
}

function startsWith(
  arg: NonNullable<ReturnType<typeof lambda>>,
  values: Values,
  remaining: Set<string>,
) {
  const receiver = method({ value: arg.body, name: "startsWith" });
  if (!identifier({ value: receiver, name: arg.name }) || arg.body.type !== "CallExpression")
    return;
  const [text] = arg.body.arguments;
  if (text?.type !== "BinaryExpression" || text.operator !== "+") return;
  if (arg.body.arguments.length !== 1) return;
  const root = stringValue(text.left, values);
  const suffix = literal(text.right);
  if (root !== undefined && suffix !== undefined)
    return [...remaining].filter((path) => path.startsWith(root + suffix));
  return;
}

function combined(value: Expression, take: Fn, values: Values, lists: Lists) {
  const items = spread(value);
  if (!items) return;
  const result: string[] = [];
  for (const arg of items) {
    const paths = arg.type === "Identifier" ? lists.get(arg.name) : takeFiles(arg, take, values);
    if (!paths) return;
    result.push(...paths);
  }
  return result.sort();
}

function seeded(expr: Expression, source: string) {
  return (
    expr.type === "NewExpression" &&
    identifier({ value: expr.callee, name: "Set" }) &&
    expr.arguments.length === 1 &&
    identifier({ value: expr.arguments[0], name: source })
  );
}

function deletion(
  loop: Statement | undefined,
  source: string,
  remaining: string,
  asserted: boolean,
) {
  if (loop?.type !== "ForOfStatement" || !identifier({ value: loop.right, name: source }))
    return false;
  if (loop.left.type !== "VariableDeclaration" || loop.body.type !== "ExpressionStatement")
    return false;
  const item = loop.left.declarations[0]?.id;
  if (item?.type !== "Identifier") return false;
  return removes(loop.body.expression, remaining, item.name, asserted);
}
function removes(expr: Expression, remaining: string, item: string, asserted: boolean) {
  if (expr.type !== "CallExpression") return false;
  const call = asserted ? expr.arguments[0] : expr;
  if (call?.type !== "CallExpression") return false;

  return (
    identifier({ value: method({ value: call, name: "delete" }), name: remaining }) &&
    identifier({ value: call.arguments[0], name: item })
  );
}

export type Split = {
  fn: Fn;
  syntax: ScopedProgram;
  required: string[];
  vars: Values;
  all: string;
  release: string;
  pi: string;
  fast: string;
};

export function spread(value: Expression | undefined) {
  const array = value && unsorted(value);
  if (array?.type !== "ArrayExpression") return;
  const args: Expression[] = [];
  for (const item of array.elements) {
    if (item?.type !== "SpreadElement") return;
    args.push(item.argument);
  }
  return args;
}

function remainder(value: Expression | undefined) {
  const args = spread(value);
  if (args?.length === 1 && args[0]?.type === "Identifier") return args[0].name;
  return;
}

// A comparison can still have a Set-based runner on the base side. Remove this
// adapter once supported bases declare their partition as data.
export function legacyPartition(input: Split) {
  const { vars, syntax, required, release, pi, fast } = input;
  const name = remainder(vars.get(fast));
  const reserved = vars.get(release);
  const joined = vars.get(pi);
  if (!name || !reserved || !joined) return;
  const parts = legacySteps({ input, name, vars });
  if (!parts) return;
  const { take, selection } = parts;
  const values = directConstants(syntax.program.body);
  const picked = takeFiles(reserved, take, values);
  if (!picked) return;
  const files = new Set(required);
  for (const path of picked) files.delete(path);
  const group = filtered(selection.value, values, files, name);
  if (!group) return;
  const combinedGroup = combined(joined, take, values, new Map([[selection.name, group]]));
  if (!combinedGroup) return;
  for (const path of combinedGroup) files.delete(path);
  return { release: picked, pi: combinedGroup, fast: [...files] };
}

function statements(fn: Fn) {
  return fn.body?.body ?? [];
}
function legacySteps({ input, name, vars }: { input: Split; name: string; vars: Values }) {
  const body = statements(input.fn);
  const take = body.find((node) => node.type === "FunctionDeclaration");
  const remove = body.find((node) => node.type === "ForOfStatement");
  const seed = vars.get(name);
  if (take?.type !== "FunctionDeclaration" || !remove || !seed || !seeded(seed, input.all)) return;
  if (remove.right.type !== "Identifier") return;
  const selection = { name: remove.right.name, value: vars.get(remove.right.name) };
  if (!selection.value || !loops({ take, remove, name, selected: selection.name })) return;
  if (!ordered({ input, body, take, remove, seed, filter: selection.value })) return;
  return { take, selection: { name: selection.name, value: selection.value } };
}
type Loops = { take: Fn; remove: Statement; name: string; selected: string };
function loops({ take, remove, name, selected }: Loops) {
  const body = take.body?.body;
  const files = declaration(body?.[0]);
  return (
    files && deletion(body?.[1], files.name, name, true) && deletion(remove, selected, name, false)
  );
}
type Legacy = {
  input: Split;
  body: Statement[];
  take: Fn;
  remove: Statement;
  seed: Expression;
  filter: Expression;
};
function ordered({ input, body, take, remove, seed, filter }: Legacy) {
  const { vars, all, release, pi, fast } = input;
  const get = (key: string) => vars.get(key);
  const declarations = [get(all), seed, get(release), filter, get(pi), get(fast)];
  let end = 0;
  for (const expr of declarations) {
    if (!expr || expr.start < end) return false;
    end = expr.end;
    if (expr === filter) {
      if (remove.start < end) return false;
      end = remove.end;
    }
  }
  return body.every(
    (node) =>
      node === take ||
      node === remove ||
      node.type === "ExpressionStatement" ||
      node.type === "ReturnStatement" ||
      declarations.includes(declaration(node)?.value),
  );
}
export function declaration(node: Statement | undefined) {
  if (
    node?.type !== "VariableDeclaration" ||
    node.kind !== "const" ||
    node.declarations.length !== 1
  )
    return;
  const [decl] = node.declarations;
  if (decl?.id.type === "Identifier" && decl.init) return { name: decl.id.name, value: decl.init };
  return;
}

type PlanLists = { fn: Fn; syntax: ScopedProgram; names: string[]; fast?: string };
export function intactLists({ fn, syntax, names, fast }: PlanLists) {
  const safe = new WeakSet<object>();
  let intact = true;
  new Visitor({
    VariableDeclarator({ id }) {
      safe.add(id);
    },
    ObjectPattern({ properties }) {
      for (const prop of properties)
        if (prop.type === "Property" && prop.value.type === "Identifier") safe.add(prop.value);
    },
    Property(node) {
      if (!node.computed) safe.add(node.key);
      if (node.shorthand || identifier({ value: node.key, name: "files" })) safe.add(node.value);
    },
    ArrayExpression({ elements }) {
      for (const item of elements) {
        if (item?.type !== "SpreadElement") continue;
        const value = item.argument;
        safe.add(value);
        if (value.type !== "CallExpression" || !fast) continue;
        const [arg] = value.arguments;
        if (arg && identifier({ value: arg, name: fast })) safe.add(arg);
      }
    },
    MemberExpression(node) {
      if (!node.computed) safe.add(node.property);
      if (identifier({ value: node.property, name: "length" })) safe.add(node.object);
    },
    CallExpression(node) {
      const guard = checked({ call: node, syntax });
      if (guard) for (const arg of node.arguments) safe.add(arg);
      for (const name of ["map", "flatMap", "sort"]) {
        const object = method({ value: node, name });
        if (object) safe.add(object);
      }
    },
    NewExpression({ callee, arguments: args }) {
      if (identifier({ value: callee, name: "Set" })) for (const arg of args) safe.add(arg);
    },
    Identifier(node) {
      if (names.includes(node.name) && !safe.has(node)) intact = false;
    },
  }).visit(program(fn));
  return intact;
}
