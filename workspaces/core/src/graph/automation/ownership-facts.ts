import { Schema as S } from "effect";
import { Span } from "../syntax/file-schema.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type * as Oxc from "oxc-parser";
import { fingerprint } from "../../snapshot/index.ts";
import { unwrap } from "../syntax/typescript-syntax.ts";

export const Ownership = S.Struct({
  at: Span,
  kind: S.Literals(["forwarding-module", "pass-through", "schema", "constant", "dispatch-table"]),
  name: S.String,
  identity: S.String,
});
export type OwnershipFact = typeof Ownership.Type;
type Kind = OwnershipFact["kind"];
function result(fn: Oxc.Function | Oxc.ArrowFunctionExpression) {
  if (!fn.body || fn.async || fn.generator) return;
  if (fn.body.type !== "BlockStatement") return unwrap(fn.body);
  if (fn.body.body.length !== 1) return;
  const statement = fn.body.body[0];
  if (statement?.type === "ReturnStatement" && statement.argument)
    return unwrap(statement.argument);
  return;
}

function forwards(fn: Oxc.Function | Oxc.ArrowFunctionExpression) {
  const expr = result(fn);
  if (expr?.type !== "CallExpression" || expr.optional) return false;
  if (expr.callee.type !== "Identifier" || fn.params.length !== expr.arguments.length) return false;
  return fn.params.every((p, i) => {
    const arg = expr.arguments[i];
    return p.type === "Identifier" && arg?.type === "Identifier" && arg.name === p.name;
  });
}

function shape(name: string, expr: Oxc.Expression): Kind | undefined {
  if (expr.type === "CallExpression" && /Schema$|Codec$/u.test(name)) return "schema";
  if (expr.type === "ObjectExpression" && expr.properties.length >= 2) return "dispatch-table";
  if (expr.type === "Literal" && /^[A-Z][A-Z0-9_]+$/u.test(name)) return "constant";
  return;
}

function signature(kind: Kind, name: string, expr: Oxc.Expression) {
  const syntax = JSON.stringify(expr, (key, value: unknown) => {
    if (["start", "end", "raw", "loc", "range"].includes(key)) return;
    return typeof value === "bigint" ? String(value) : value;
  });
  return fingerprint([kind, kind === "constant" ? name : null, syntax]);
}

function forwarding(program: Oxc.Program) {
  return (
    program.body.length > 0 &&
    program.body.every(
      (s) =>
        s.type === "ExportAllDeclaration" || (s.type === "ExportNamedDeclaration" && !!s.source),
    )
  );
}

export function ownershipFacts({
  source,
  program,
  facts,
}: ScopedProgram & { facts: OwnershipFact[] }): Oxc.VisitorObject {
  const { path } = source;
  if (forwarding(program))
    facts.push({
      at: source.at(0),
      kind: "forwarding-module",
      name: path,
      identity: fingerprint(path),
    });
  function wrapper(name: string, fn: Oxc.Function | Oxc.ArrowFunctionExpression) {
    if (forwards(fn))
      facts.push({
        at: source.at(fn.start),
        kind: "pass-through",
        name,
        identity: fingerprint([path, name]),
      });
  }
  return {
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
  };
}
