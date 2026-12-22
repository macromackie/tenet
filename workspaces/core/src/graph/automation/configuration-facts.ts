import { Schema as S } from "effect";
import { Span } from "../syntax/file-schema.ts";
import type { ScopedProgram } from "../syntax/scope-visitor.ts";
import type { VisitorObject, MemberExpression, Expression } from "oxc-parser";
import { Source } from "../syntax/source.ts";

export const Configuration = S.Struct({
  at: Span,
  kind: S.Literals(["reader", "producer", "fallback", "legacy-alias", "catch-default", "dispatch"]),
  name: S.String,
  alternative: S.optionalKey(S.String),
});
export type ConfigurationFact = typeof Configuration.Type;
function key(node: MemberExpression) {
  const prop = node.property;
  if (!node.computed && prop.type === "Identifier") return prop.name;
  if (prop.type === "Literal" && typeof prop.value === "string") return prop.value;
  return;
}

function env(node: Expression, scopes: ScopedProgram["scopes"]) {
  if (node.type !== "MemberExpression" || key(node) !== "env") return false;
  const owner = node.object;
  if (owner.type === "Identifier")
    return (
      ["process", "Bun"].includes(owner.name) && scopes.at(owner).lookup(owner.name) === undefined
    );
  return owner.type === "MetaProperty" && owner.meta.name === "import";
}

function variable(node: Expression, scopes: ScopedProgram["scopes"]) {
  if (node.type === "MemberExpression" && env(node.object, scopes)) return key(node);
  return;
}

function label(node: Expression): string | undefined {
  if (node.type === "Identifier") return node.name;
  if (node.type === "MemberExpression") return key(node);
  if (node.type === "CallExpression") return label(node.callee);
  return;
}

export function configurationFacts({
  source: src,
  scopes,
  facts,
}: ScopedProgram & { facts: ConfigurationFact[] }): VisitorObject {
  const writes = new Set<number>();
  return {
    VariableDeclarator(node) {
      if (!node.init || !env(node.init, scopes) || node.id.type !== "ObjectPattern") return;
      for (const p of node.id.properties) {
        if (p.type === "Property" && p.key.type === "Identifier")
          facts.push({ at: src.at(p.start), kind: "reader", name: p.key.name });
      }
    },
    AssignmentExpression(node) {
      if (node.left.type !== "MemberExpression") return;
      if (node.operator === "=") writes.add(node.left.start);
      const name = variable(node.left, scopes);
      if (name) facts.push({ at: src.at(node.start), kind: "producer", name });
    },
    MemberExpression(node) {
      if (writes.has(node.start)) return;
      const name = variable(node, scopes);
      if (name) facts.push({ at: src.at(node.start), kind: "reader", name });
    },
    LogicalExpression(node) {
      if (node.operator === "&&") return;
      const primary = variable(node.left, scopes);
      const secondary = variable(node.right, scopes);
      const name = primary ?? label(node.left);
      if (!name) return;
      const at = src.at(node.start);
      const alternative = secondary ?? label(node.right) ?? "<default>";
      if (primary && secondary) facts.push({ at, kind: "legacy-alias", name, alternative });
      else facts.push({ at, kind: "fallback", name, alternative });
    },
    CatchClause(node) {
      const last = node.body.body.at(-1);
      if (last?.type === "ReturnStatement")
        facts.push({ at: src.at(last.start), kind: "catch-default", name: "catch" });
    },
    SwitchStatement(node) {
      const name = label(node.discriminant);
      if (name) facts.push({ at: src.at(node.start), kind: "dispatch", name });
    },
  };
}

export function environmentFacts(path: string, text: string) {
  const source = new Source(path, text);
  const facts: ConfigurationFact[] = [];
  for (const match of text.matchAll(/^\s*(?:export\s+)?([A-Z][A-Z_0-9]+)\s*(?:=|:)/gmu)) {
    if (match[1]) facts.push({ at: source.at(match.index), kind: "producer", name: match[1] });
  }
  for (const match of text.matchAll(/\$(?:\{|\{\{\s*env\.)?([A-Z][A-Z_0-9]+)\b/gu)) {
    if (match[1]) facts.push({ at: source.at(match.index), kind: "reader", name: match[1] });
  }
  return facts;
}
