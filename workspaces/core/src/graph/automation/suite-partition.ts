import { Visitor, type Expression, type Function as Fn, type CallExpression } from "oxc-parser";
import { directConstants } from "../syntax/ast-scan.ts";
import { checked } from "./suite-membership.ts";
import {
  constants,
  filters,
  identifier,
  lambda,
  literal,
  method,
  unsorted,
} from "./path-filters.ts";
import { propertyName } from "../syntax/expression-references.ts";
import { legacyPartition, spread, type Split } from "./suite-lists.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";

type Input = { syntax: ScopedProgram; fn: Fn; paths: readonly string[] };
type Argument = CallExpression["arguments"][number] | undefined;

function fields(value: Expression | undefined | null) {
  if (value?.type !== "ObjectExpression") return;
  const result = new Map<string, Expression>();
  for (const prop of value.properties) {
    if (prop.type !== "Property" || prop.computed || prop.key.type !== "Identifier") return;
    if (result.has(prop.key.name) || prop.kind !== "init") return;
    result.set(prop.key.name, prop.value);
  }
  return result;
}

function returned(fn: Fn) {
  const result = fn.body?.body.at(-1);
  if (result?.type !== "ReturnStatement") return;
  const keys = fields(result.argument);
  if (keys?.size !== 3) return;
  const binding = (value: Expression | undefined) =>
    value?.type === "Identifier" ? value.name : undefined;
  const release = binding(keys.get("release"));
  const pi = binding(keys.get("pi"));
  const fast = binding(keys.get("fast"));
  if (release && pi && fast) return { release, pi, fast };
  return;
}

type Groups = Pick<Split, "release" | "pi" | "fast">;
function wholeUnion({ value, groups }: { value: Expression; groups: Groups }) {
  const items = spread(value);
  if (!items || !items.every((item) => item.type === "Identifier")) return false;
  const remaining = new Set(Object.values(groups));
  return items.length === 3 && items.every((item) => remaining.delete(item.name));
}

function lengthAssertion({ call, syntax }: { call: CallExpression; syntax: ScopedProgram }) {
  const { callee, arguments: args } = call;
  if (callee.type !== "Identifier" || args.length !== 1) return false;
  const ref = syntax.scopes.at(callee).lookup(callee.name);
  if (ref?.specifier !== "node:assert" || ref.name !== "ok" || ref.typeOnly) return false;
  return lengthCheck(args[0]);
}
function lengthCheck(test: Argument) {
  if (test?.type !== "BinaryExpression" || test.right.type !== "Literal") return false;
  const left = test.left;
  return (
    left.type === "MemberExpression" &&
    left.object.type === "Identifier" &&
    propertyName(left) === "length"
  );
}

function guard({ fn, syntax }: Input) {
  let proof;
  if (!fn.body) return;
  for (const node of fn.body.body.slice(0, -1)) {
    if (node.type === "VariableDeclaration") continue;
    if (["FunctionDeclaration", "ForOfStatement"].includes(node.type)) continue;
    if (node.type !== "ExpressionStatement" || node.expression.type !== "CallExpression") return;
    const call = node.expression;
    if (lengthAssertion({ call, syntax })) continue;
    const check = checked({ call, syntax });
    if (!check || proof) return;
    proof = { ...check, at: node.start };
  }
  return proof;
}

function fileList(value: Expression | undefined) {
  if (value?.type !== "ArrayExpression") return;
  const paths = value.elements.map(literal);
  if (paths.every((path) => path !== undefined)) return paths;
  return;
}

type Access = { value: Argument; path: "reserved" | "pi.files" | "pi.prefix" };
function receiver({ value, path }: Access) {
  for (const key of path.split(".").reverse()) {
    if (value?.type !== "MemberExpression" || propertyName(value) !== key) return;
    value = value.object;
  }
  return value;
}
function data({ syntax, reservation }: { syntax: ScopedProgram; reservation: Expression }) {
  const root = receiver({ value: reservation, path: "reserved" });
  if (root?.type !== "Identifier") return;
  const name = root.name;
  if (syntax.scopes.at(root).declaringScope(name) !== syntax.scopes.root) return;
  const init = directConstants(syntax.program.body).get(name);
  const declaration = fields(init?.type === "TSAsExpression" ? init.expression : init);
  if (declaration?.size !== 2) return;
  return selections({ name, declaration });
}
function selections({ name, declaration }: { name: string; declaration: Map<string, Expression> }) {
  const pi = fields(declaration.get("pi"));
  if (pi?.size !== 2) return;
  const release = fileList(declaration.get("reserved"));
  const files = fileList(pi.get("files"));
  const prefix = literal(pi.get("prefix"));
  if (!release?.length || !files || !prefix) return;
  return { name, release, files, prefix };
}

// A const assertion alone does not protect the arrays. Only copies and the
// primitive prefix may escape the declaration, including in the Pi sharder.
function readOnly({ syntax: { program, scopes }, name }: { syntax: ScopedProgram; name: string }) {
  const safe = new WeakSet<object>();
  let intact = true;
  new Visitor({
    VariableDeclarator({ id }) {
      safe.add(id);
    },
    ArrayExpression({ elements }) {
      for (const item of elements) {
        if (item?.type !== "SpreadElement") continue;
        const root =
          receiver({ value: item.argument, path: "reserved" }) ??
          receiver({ value: item.argument, path: "pi.files" });
        if (root) safe.add(root);
      }
    },
    CallExpression(node) {
      if (!method({ value: node, name: "startsWith" })) return;
      const root = receiver({ value: node.arguments[0], path: "pi.prefix" });
      if (root) safe.add(root);
    },
    Identifier(node) {
      if (
        node.name === name &&
        !safe.has(node) &&
        scopes.at(node).declaringScope(name) === scopes.root
      )
        intact = false;
    },
  }).visit(program);
  return intact;
}

type Filter = { input: Split; value: Expression };
function predicate({ input, value }: Filter) {
  if (identifier({ value: method({ value, name: "filter" }), name: input.all }))
    return lambda(value);
  return;
}
function prefixFilter({ input, value, name }: Filter & { name: string }) {
  const arg = predicate({ input, value });
  if (!arg) return false;
  const call = arg.body;
  if (call.type !== "CallExpression" || call.arguments.length !== 1) return false;
  if (!identifier({ value: method({ value: call, name: "startsWith" }), name: arg.name }))
    return false;
  const root = receiver({ value: call.arguments[0], path: "pi.prefix" });
  return (
    identifier({ value: root, name }) &&
    !!root &&
    input.syntax.scopes.at(root).declaringScope(name) === input.syntax.scopes.root
  );
}

function exclusion({ value, path }: { value: Expression; path: string }) {
  if (value.type !== "UnaryExpression" || value.operator !== "!") return;
  const call = value.argument;
  if (call.type !== "CallExpression" || call.arguments.length !== 1) return;
  const list = method({ value: call, name: "includes" });
  if (list?.type !== "Identifier" || list.name === path) return;
  if (identifier({ value: call.arguments[0], name: path })) return list.name;
  return;
}

function complement({ input, value }: Filter) {
  const arg = predicate({ input, value });
  if (!arg) return false;
  const { body, name } = arg;
  if (body.type !== "LogicalExpression" || body.operator !== "&&") return false;
  const excluded = new Set(
    [body.left, body.right].map((value) => exclusion({ value, path: name })),
  );
  return excluded.has(input.release) && excluded.has(input.pi);
}

function declarative(input: Split) {
  const { vars } = input;
  const release = spread(vars.get(input.release));
  const pi = spread(vars.get(input.pi));
  const fast = vars.get(input.fast);
  if (release?.length !== 1 || !release[0] || pi?.length !== 2 || !fast) return;
  const config = data({ syntax: input.syntax, reservation: release[0] });
  if (!config || !readOnly({ syntax: input.syntax, name: config.name })) return;
  return evaluate({ input, config, pi, fast });
}
type Evaluation = {
  input: Split;
  config: NonNullable<ReturnType<typeof data>>;
  pi: Expression[];
  fast: Expression;
};
function evaluate({ input, config, pi, fast }: Evaluation) {
  const files = pi.find((item) => item.type === "MemberExpression");
  const root = receiver({ value: files, path: "pi.files" });
  if (!identifier({ value: root, name: config.name })) return;
  const group = pi.find((item) => item.type === "Identifier");
  const filter = group && input.vars.get(group.name);
  if (
    !filter ||
    !prefixFilter({ input, value: filter, name: config.name }) ||
    !complement({ input, value: fast })
  )
    return;
  if (!ordered({ input, filter })) return;
  const review = input.required.filter((path) => path.startsWith(config.prefix));
  const selected = [...config.files, ...review];
  const excluded = new Set([...config.release, ...selected]);
  return {
    release: config.release,
    pi: selected,
    fast: input.required.filter((path) => !excluded.has(path)),
  };
}

function ordered({ input, filter }: { input: Split; filter: Expression }) {
  const { vars } = input;
  const all = vars.get(input.all);
  const release = vars.get(input.release);
  const pi = vars.get(input.pi);
  const fast = vars.get(input.fast);
  if (!all || !release || !pi || !fast) return false;
  const known = new Set([all, release, filter, pi, fast]);
  if (known.size !== 5 || all.end > filter.start || filter.end > pi.start) return false;
  if (Math.max(pi.end, release.end) > fast.start) return false;
  return input.fn.body?.body
    .slice(0, -1)
    .every(
      (node) =>
        node.type === "ExpressionStatement" ||
        (node.type === "VariableDeclaration" &&
          node.kind === "const" &&
          node.declarations.every(
            (d) => d.init && d.id.type === "Identifier" && known.has(d.init),
          )),
    );
}

export function partition(input: Input) {
  const { fn, syntax, paths } = input;
  const [source] = fn.params;
  const keys = returned(fn);
  const proof = guard(input);
  if (
    source?.type !== "Identifier" ||
    !keys ||
    !proof ||
    !wholeUnion({ value: proof.source, groups: keys })
  )
    return;
  const variables = constants(fn);
  const all = proof.required;
  const inventory = variables.get(all);
  if (
    !inventory ||
    !identifier({
      value: method({ value: unsorted(inventory), name: "filter" }),
      name: source.name,
    })
  )
    return;
  if (![...variables.values()].every((value) => value.end < proof.at)) return;
  const test = filters({ variables, source: source.name, mode: "" }).get(all);
  if (!test) return;
  const required = paths.filter(test).sort();
  const split = { fn, syntax, all, required, vars: variables, ...keys };
  return verified(split);
}
function verified(split: Split) {
  const { required } = split;
  const result = declarative(split) ?? legacyPartition(split);
  if (!result) return;
  const actual = [...result.release, ...result.pi, ...result.fast].sort();
  if (actual.length === required.length && actual.every((path, index) => path === required[index]))
    return result;
  return;
}
