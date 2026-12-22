import {
  rootFunction,
  suiteSelection,
  argumentsOf,
  type Step,
  type Inputs,
} from "./suite-arguments.ts";
import {
  Visitor,
  type Function as Fn,
  type CallExpression,
  type ArrayExpression,
} from "oxc-parser";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import { propertyName } from "../syntax/expression-references.ts";
import {
  constants,
  program,
  stableInputs,
  planSource,
  identifier,
  filters,
  literal,
  method,
} from "./path-filters.ts";
import { membership } from "./suite-membership.ts";

type Functions = Map<string, Fn>;
type Group = NonNullable<ReturnType<typeof membership>>;
type Runner = {
  variables: ReturnType<typeof constants>;
  fn: Fn;
  functions: Functions;
  source: string;
  mode: string;
};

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

function declarations({ program }: ScopedProgram) {
  const functions: Functions = new Map();
  for (const node of program.body) {
    const fn = node.type === "ExportNamedDeclaration" ? node.declaration : node;
    if (fn?.type === "FunctionDeclaration" && fn.id) functions.set(fn.id.name, fn);
  }
  return functions;
}
function inventory(syntax: ScopedProgram) {
  const { program, scopes } = syntax;
  const functions = declarations(syntax);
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

type Expansion = { syntax: ScopedProgram; paths: readonly string[] };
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
    const match = filters(runner).get(group.required);
    const step = mapping({ runner, group });
    if (!step || !match) continue;
    argumentsOf({ group: { ...group, match }, fn: step, paths, inputs });
    const list = sourceField({ runner, group });
    if (list) workflows({ fn: list, runner, paths, inputs });
  }
  return (item: ArrayExpression["elements"][number]) => item && inputs.get(item);
}

function directStep({ syntax, fn }: { syntax: ScopedProgram; fn: Fn }) {
  const result = fn.body?.body.at(-1);
  if (result?.type !== "ReturnStatement" || result.argument?.type !== "CallExpression") return;
  const expr = result.argument;
  if (!method({ value: expr, name: "map" }) || expr.arguments.length !== 1) return;
  const [callback] = expr.arguments;
  if (callback?.type !== "Identifier") return;
  return rootFunction({ syntax, id: callback });
}

type Candidate = Expansion & { fn: Fn; step: Fn; source: string };
function verifiedPlan({ syntax, paths, fn, step, source }: Candidate) {
  const runner = { fn, source, variables: constants(fn), syntax, paths, mode: "" };
  const group = membership(runner);
  if (
    !group ||
    !identifier({ value: method({ value: group.mapping, name: "map" }), name: group.collection })
  )
    return;
  const selected = suiteSelection({ ...runner, ...group });
  if (!selected?.match) return;
  const inputs: Inputs = new WeakMap();
  const command = argumentsOf({
    group: { ...group, match: selected.match },
    fn: step,
    paths,
    inputs,
  });
  if (!command) return;
  const args = command.elements.flatMap(
    (item) => (item && inputs.get(item)) || [literal(item) ?? "$"],
  );
  const exported = syntax.program.body.some(
    (n) => n.type === "ExportNamedDeclaration" && n.declaration === fn,
  );
  return { exported, command, args, step, partition: selected.partition, key: selected.key };
}

// A compiler shared by partition consumers earns credit only for the complete
// pair. Neither a missing mapping nor another compiler can supply its peer.
export function suitePlans(syntax: ScopedProgram, paths: readonly string[]) {
  const plans: (NonNullable<ReturnType<typeof verifiedPlan>> & { name: string })[] = [];
  const incomplete = new Set<Fn>();
  for (const [name, fn] of declarations(syntax)) {
    const [first] = fn.params;
    if (first?.type !== "Identifier") continue;
    const step = directStep({ syntax, fn });
    if (!step) continue;
    const plan = verifiedPlan({ syntax, paths, fn, step, source: first.name });
    if (plan) plans.push({ ...plan, name });
    else incomplete.add(step);
  }
  return plans.filter((plan) => {
    if (incomplete.has(plan.step)) return false;
    const peers = plans.filter((other) => other.step === plan.step);
    if (!plan.partition) return peers.every((other) => !other.partition);
    return (
      peers.length === 2 &&
      peers.some((other) => other.partition === plan.partition && other.key !== plan.key)
    );
  });
}

export function workflowSelection(fn: Fn, list: string, paths: readonly string[]) {
  const [source] = fn.params;
  if (source?.type !== "Identifier" || !stableInputs(fn)) return;
  const lengthReads = new WeakSet<object>();
  let uses = 0;
  new Visitor({
    Identifier(node) {
      if (node.name === list && !lengthReads.has(node)) uses++;
    },
    MemberExpression(node) {
      if (propertyName(node) === "length") lengthReads.add(node.object);
    },
  }).visit(program(fn));
  // Only the declaration and the command spread may use the list beyond length checks.
  if (uses !== 2) return;
  const filter = filters({ variables: constants(fn), source: source.name, mode: "" }).get(list);
  const matches = filter && paths.filter(filter);
  return matches?.length ? matches : undefined;
}
