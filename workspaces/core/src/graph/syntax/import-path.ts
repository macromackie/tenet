import { posix } from "node:path";
import { Visitor } from "oxc-parser";
import type * as Oxc from "oxc-parser";
import { scanProgram } from "./ast-scan.ts";
import { unwrap } from "./unwrap.ts";
import { syntaxScopes } from "./scope-visitor.ts";
import type { Scope } from "./scopes.ts";

type Constant = { kind: "segment" | "path" | "url" | "href"; value: string };
type Context = {
  scopes: ReturnType<typeof syntaxScopes>;
  constants: Map<Scope, Map<string, Oxc.Expression>>;
};

function builtin(ctx: Context, expr: Oxc.Expression, module: string, method: string) {
  if (
    expr.type === "MemberExpression" &&
    !expr.computed &&
    expr.property.type === "Identifier" &&
    expr.property.name === method &&
    expr.object.type === "Identifier"
  ) {
    method = "*";
    expr = expr.object;
  }
  if (expr.type !== "Identifier") return false;
  return imported(ctx, expr, module, method);
}
function imported(ctx: Context, expr: Oxc.IdentifierReference, module: string, method: string) {
  const binding = ctx.scopes.at(expr).lookup(expr.name);
  if (!binding?.specifier || binding.typeOnly) return false;
  return (
    (binding.specifier === module || binding.specifier === "node:" + module) &&
    (binding.name === method || (method === "*" && binding.name === "default"))
  );
}

function initializer(ctx: Context, owner: Scope | undefined, name: string) {
  return owner && ctx.constants.get(owner)?.get(name);
}

function evaluate(ctx: Context, expr: Oxc.Expression, depth: number): Constant | undefined {
  if (depth > 32) return;
  expr = unwrap(expr);
  if (expr.type === "Identifier") {
    const owner = ctx.scopes.at(expr).declaringScope(expr.name);
    const init = initializer(ctx, owner, expr.name);
    if (init && init.end < expr.start) return evaluate(ctx, init, depth + 1);
  }
  if (expr.type === "Literal" && typeof expr.value === "string")
    return { kind: "segment", value: expr.value };
  if (expr.type === "MemberExpression") return property(ctx, expr, depth);
  if (expr.type === "CallExpression") return call(ctx, expr, depth);
  return;
}

function property(ctx: Context, expr: Oxc.MemberExpression, depth: number): Constant | undefined {
  if (expr.computed || expr.property.type !== "Identifier") return;
  const key = expr.property.name;
  if (
    key === "dirname" &&
    expr.object.type === "MetaProperty" &&
    expr.object.meta.name === "import"
  )
    return { kind: "path", value: "." };
  const url = key === "href" && evaluate(ctx, expr.object, depth + 1);
  if (url && url.kind === "url") return { kind: "href", value: url.value };
  return;
}

function call(ctx: Context, expr: Oxc.CallExpression, depth: number): Constant | undefined {
  const [root, ...segments] = expr.arguments;
  if (!root || root.type === "SpreadElement") return;
  const base = evaluate(ctx, root, depth + 1);
  if (base?.kind !== "path") return;
  if (!segments.length && builtin(ctx, expr.callee, "url", "pathToFileURL"))
    return { kind: "url", value: base.value };
  if (!builtin(ctx, expr.callee, "path", "join")) return;
  return join(ctx, base.value, segments, depth);
}

function join(
  ctx: Context,
  value: string,
  segments: Oxc.CallExpression["arguments"],
  depth: number,
): Constant | undefined {
  for (const part of segments) {
    if (part.type === "SpreadElement") return;
    const next = evaluate(ctx, part, depth + 1);
    if (next?.kind !== "segment" || /[\\\0?#%]/u.test(next.value)) return;
    value = posix.join(value, next.value);
  }
  return { kind: "path", value };
}

function initialize(program: Oxc.Program) {
  const scopes = syntaxScopes(program);
  const constants: Context["constants"] = new Map();
  const writes = new Set<string>();
  scanProgram(program, [
    { start: program.start, end: program.end, targets: [{ refs: new Set(), writes }] },
  ]);
  new Visitor({
    VariableDeclaration(node) {
      if (node.kind !== "const") return;
      for (const { id, init } of node.declarations)
        if (id.type === "Identifier" && init && !writes.has(id.name))
          constants.getOrInsertComputed(scopes.at(id), () => new Map()).set(id.name, init);
    },
  }).visit(program);
  return { scopes, constants };
}

export function importPaths(program: Oxc.Program) {
  let context: Context | undefined;
  return (expr: Oxc.Expression) => {
    const result = evaluate((context ??= initialize(program)), expr, 0);
    if (result?.kind !== "url" && result?.kind !== "href") return;
    if (!result.value || result.value === ".") return;
    return result.value.startsWith("../") ? result.value : "./" + result.value;
  };
}
