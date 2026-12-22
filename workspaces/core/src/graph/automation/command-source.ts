import type { ImportEdge } from "../syntax/file-schema.ts";
import { Effect } from "effect";
import {
  Visitor,
  type ObjectExpression,
  type Function as Fn,
  type Program,
  type CallExpression,
} from "oxc-parser";
import { syntaxScopes } from "../syntax/scope-visitor.ts";
import { propertyName } from "../syntax/expression-references.ts";
import { identifier, literal, method, program as body } from "./path-filters.ts";
import type { FileQueries } from "../resolution/file-queries.ts";
import type { ParseFile } from "../resolution/parser.ts";

function allPaths(call: CallExpression) {
  const [value] = call.arguments;
  return (
    value?.type === "CallExpression" &&
    value.arguments.length === 1 &&
    !!method({ value, name: "glob" }) &&
    literal(value.arguments[0]) === "**/*"
  );
}

function runners(program: Program) {
  const result = new Map<string, Fn>();
  for (const item of program.body) {
    const node = item.type === "ExportNamedDeclaration" ? item.declaration : item;
    if (node?.type === "FunctionDeclaration" && node.id) result.set(node.id.name, node);
    if (node?.type !== "VariableDeclaration" || node.kind !== "const") continue;
    effectRunners(result, node);
  }
  return result;
}

function effectRunners(result: Map<string, Fn>, node: import("oxc-parser").VariableDeclaration) {
  for (const { id, init } of node.declarations) {
    if (id.type !== "Identifier" || init?.type !== "CallExpression") continue;
    if (!method({ value: init.callee, name: "fn" })) continue;
    const [fn] = init.arguments;
    if (fn?.type === "FunctionExpression") result.set(id.name, fn);
  }
}

// Follow a runner's options parameter into the function that invokes its plan.
function receivesPaths(program: Program, runner: string, key: string) {
  const functions = runners(program);
  const scopes = syntaxScopes(program);
  const pending = new Set([runner]);
  let found = false;
  for (const name of pending) {
    const fn = functions.get(name);
    const param = fn?.params[0];
    if (!fn || param?.type !== "Identifier") continue;
    const owner = scopes.at(fn);
    const paramName = param.name;
    function parameter(value: CallExpression["arguments"][number] | undefined) {
      return (
        value?.type === "Identifier" &&
        value.name === paramName &&
        scopes.at(value).declaringScope(value.name) === owner
      );
    }
    new Visitor({
      CallExpression(call) {
        const { callee } = call;
        if (
          callee.type === "Identifier" &&
          parameter(call.arguments[0]) &&
          scopes.at(callee).declaringScope(callee.name) === scopes.root
        )
          pending.add(callee.name);
        if (
          callee.type === "MemberExpression" &&
          propertyName(callee) === key &&
          parameter(callee.object) &&
          allPaths(call)
        )
          found = true;
      },
    }).visit(body(fn));
  }
  return found;
}

function supplied(program: Program, name: string, specifiers: Set<string> | null) {
  const scopes = syntaxScopes(program);
  let found = false;
  function callsPlan(call: CallExpression) {
    const { callee } = call;
    if (callee.type !== "Identifier") return false;
    const owner = scopes.at(callee);
    if (!specifiers) return callee.name === name && owner.declaringScope(name) === scopes.root;
    const ref = owner.lookup(callee.name);
    return ref?.name === name && !!ref.specifier && specifiers.has(ref.specifier);
  }
  new Visitor({
    CallExpression(node) {
      if (callsPlan(node) && allPaths(node)) found = true;
      const [options] = node.arguments;
      const { callee } = node;
      if (options?.type !== "ObjectExpression" || callee.type !== "Identifier") return;
      if (scopes.at(callee).declaringScope(callee.name) !== scopes.root) return;
      if (
        options.properties.some((prop) => {
          const forward = forwardedCall(prop);
          return (
            forward && callsPlan(forward.call) && receivesPaths(program, callee.name, forward.key)
          );
        })
      )
        found = true;
    },
  }).visit(program);
  return found;
}

function forwardedCall(prop: ObjectExpression["properties"][number]) {
  if (prop.type !== "Property" || prop.computed || prop.key.type !== "Identifier") return;
  const value = prop.value;
  if (value.type !== "ArrowFunctionExpression") return;
  const [param] = value.params;
  const call = value.body;
  if (param?.type !== "Identifier" || call.type !== "CallExpression") return;
  return identifier({ value: call.arguments[0], name: param.name })
    ? { call, key: prop.key.name }
    : undefined;
}

function forwardedPlans(program: Program, plan: string, specifiers: Set<string>) {
  const scopes = syntaxScopes(program);
  const result: { specifier: string; runner: string; key: string }[] = [];
  function matches(prop: ObjectExpression["properties"][number]) {
    if (
      prop.type !== "Property" ||
      prop.computed ||
      prop.key.type !== "Identifier" ||
      prop.value.type !== "Identifier"
    )
      return;
    const value = scopes.at(prop.value).lookup(prop.value.name);
    if (value?.name === plan && specifiers.has(value.specifier ?? "")) return prop.key.name;
    return;
  }
  new Visitor({
    CallExpression({ callee, arguments: [arg] }) {
      if (callee.type !== "Identifier" || arg?.type !== "ObjectExpression") return;
      const ref = scopes.at(callee).lookup(callee.name);
      if (!ref?.specifier) return;
      for (const prop of arg.properties) {
        const key = matches(prop);
        if (key) result.push({ specifier: ref.specifier, runner: ref.name, key });
      }
    },
  }).visit(program);
  return result;
}

function staticSources(path: string, links: Effect.Success<ReturnType<FileQueries["imports"]>>) {
  if (links.gaps.length || links.issues.length) return;
  const exact = links.value.filter((e) => e.to === path && e.kind === "static" && !e.typeOnly);
  if (exact.length) return new Set(exact.map((e) => e.specifier));
  return;
}
type Input = Pick<FileQueries, "imports" | "reverse"> & { parse: ParseFile };
export const completeSource = Effect.fnUntraced(function* (
  ctx: Input,
  path: string,
  program: Program,
  name: string,
  exported: boolean,
) {
  if (supplied(program, name, null)) return true;
  if (!exported) return false;
  for (const caller of (yield* ctx.reverse(path)).value) {
    const links = yield* ctx.imports(caller);
    const specifiers = staticSources(path, links);
    if (!specifiers) continue;
    const file = yield* ctx.parse(caller);
    if (!file.value || !file.program || file.gaps.length) continue;
    if (supplied(file.program, name, specifiers)) return true;
    if (yield* suppliedToRunner(ctx, links.value, forwardedPlans(file.program, name, specifiers)))
      return true;
  }
  return false;
});

const suppliedToRunner = Effect.fnUntraced(function* (
  ctx: Input,
  links: readonly ImportEdge[],
  plans: ReturnType<typeof forwardedPlans>,
) {
  for (const { specifier, runner, key } of plans) {
    const target = links.find(
      (e) => e.specifier === specifier && e.kind === "static" && !e.typeOnly,
    )?.to;
    if (!target) continue;
    const file = yield* ctx.parse(target);
    if (file.value && file.program && !file.gaps.length && receivesPaths(file.program, runner, key))
      return true;
  }
  return false;
});
