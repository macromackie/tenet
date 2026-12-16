import {
  Visitor,
  type Program,
  type Function as Fn,
  type ArrowFunctionExpression,
  type Expression,
} from "oxc-parser";
import { fingerprint } from "../snapshot/index.ts";
import { Source } from "./source.ts";
import type { Span } from "./model.ts";
import { unwrap } from "./typescript.ts";

type Kind = "forwarding-module" | "pass-through" | "schema" | "constant" | "dispatch-table";
export type OwnershipFact = { kind: Kind; at: Span; name: string; identity: string };

function result(fn: Fn | ArrowFunctionExpression) {
  if (!fn.body || fn.async || fn.generator) return;
  if (fn.body.type !== "BlockStatement") return unwrap(fn.body);
  if (fn.body.body.length !== 1) return;
  const statement = fn.body.body[0];
  if (statement?.type === "ReturnStatement" && statement.argument)
    return unwrap(statement.argument);
  return;
}

function forwards(fn: Fn | ArrowFunctionExpression) {
  const expr = result(fn);
  if (expr?.type !== "CallExpression" || expr.optional) return false;
  if (expr.callee.type !== "Identifier" || fn.params.length !== expr.arguments.length) return false;
  return fn.params.every((p, i) => {
    const arg = expr.arguments[i];
    return p.type === "Identifier" && arg?.type === "Identifier" && arg.name === p.name;
  });
}

function shape(name: string, expr: Expression): Kind | undefined {
  if (expr.type === "CallExpression" && /Schema$|Codec$/u.test(name)) return "schema";
  if (expr.type === "ObjectExpression" && expr.properties.length >= 2) return "dispatch-table";
  if (expr.type === "Literal" && /^[A-Z][A-Z0-9_]+$/u.test(name)) return "constant";
  return;
}

function signature(kind: Kind, name: string, expr: Expression) {
  const syntax = JSON.stringify(expr, (key, value: unknown) => {
    if (["start", "end", "raw", "loc", "range"].includes(key)) return;
    return typeof value === "bigint" ? String(value) : value;
  });
  return fingerprint([kind, kind === "constant" ? name : null, syntax]);
}

function forwarding(program: Program) {
  return (
    program.body.length > 0 &&
    program.body.every(
      (s) =>
        s.type === "ExportAllDeclaration" || (s.type === "ExportNamedDeclaration" && !!s.source),
    )
  );
}

export function ownershipFacts(path: string, text: string, program: Program) {
  const source = new Source(path, text);
  const facts: OwnershipFact[] = [];
  if (forwarding(program))
    facts.push({
      at: source.at(0),
      kind: "forwarding-module",
      name: path,
      identity: fingerprint(path),
    });
  function wrapper(name: string, fn: Fn | ArrowFunctionExpression) {
    if (forwards(fn))
      facts.push({
        at: source.at(fn.start),
        kind: "pass-through",
        name,
        identity: fingerprint([path, name]),
      });
  }
  new Visitor({
    FunctionDeclaration(node) {
      if (node.id) wrapper(node.id.name, node);
    },
    VariableDeclaration(node) {
      if (node.kind !== "const") return;
      for (const decl of node.declarations) {
        if (decl.id.type !== "Identifier" || !decl.init) continue;
        const name = decl.id.name;
        const expr = unwrap(decl.init);
        if (expr.type === "ArrowFunctionExpression" || expr.type === "FunctionExpression")
          wrapper(name, expr);
        const kind = shape(name, expr);
        if (kind)
          facts.push({
            kind,
            name,
            at: source.at(decl.start),
            identity: signature(kind, name, expr),
          });
      }
    },
  }).visit(program);
  return facts;
}

export function ownershipCandidates(
  facts: OwnershipFact[],
  imports: ReadonlyMap<string, readonly string[]>,
) {
  const callers = new Map<string, Set<string>>();
  for (const [from, targets] of imports)
    for (const to of targets) callers.getOrInsertComputed(to, () => new Set()).add(from);
  const declarations = new Map<string, OwnershipFact[]>();
  const wrappers = [];
  for (const fact of facts) {
    if (fact.kind === "pass-through" || fact.kind === "forwarding-module") {
      const consumers = [...(callers.get(fact.at.path) ?? [])];
      wrappers.push({ ...fact, consumers, singleConsumer: consumers.length === 1 });
    } else declarations.getOrInsertComputed(fact.identity, () => []).push(fact);
  }
  const duplicates = [...declarations.values()].filter(
    (group) => new Set(group.map((f) => f.at.path)).size > 1,
  );
  return { wrappers, duplicates };
}
