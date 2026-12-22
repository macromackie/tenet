import { importPaths } from "./import-path.ts";
import type * as Oxc from "oxc-parser";
import type { Expression, VisitorObject } from "oxc-parser";
import type { Source } from "./source.ts";

type Origin = "argv_bundle" | "file_url";

type Origins = Map<string, Origin>;

function member(node: Extract<Expression, { type: "MemberExpression" }>, origins: Origins) {
  if (node.object.type !== "Identifier") return dependency(node.object, origins);
  if (
    node.object.name === "process" &&
    node.property.type === "Identifier" &&
    node.property.name === "argv"
  )
    return "argv_bundle";
  return origins.get(node.object.name);
}

function call(
  node: Extract<Expression, { type: "CallExpression" | "NewExpression" }>,
  origins: Origins,
) {
  for (const arg of node.arguments) {
    if (arg.type !== "SpreadElement" && dependency(arg, origins) === "argv_bundle")
      return "argv_bundle";
  }
  if (node.callee.type === "Identifier" && node.callee.name === "pathToFileURL") return "file_url";
  if (node.callee.type === "MemberExpression") return dependency(node.callee, origins);
  return;
}

function compound(node: Expression, origins: Origins) {
  switch (node.type) {
    case "LogicalExpression":
    case "BinaryExpression":
      if (node.left.type !== "PrivateIdentifier")
        return dependency(node.left, origins) ?? dependency(node.right, origins);
      return;
    case "TemplateLiteral":
      for (const part of node.expressions) {
        const origin = dependency(part, origins);
        if (origin) return origin;
      }
  }
  return;
}

function dependency(node: Expression, origins: Origins): Origin | undefined {
  switch (node.type) {
    case "Identifier":
      return origins.get(node.name);
    case "MemberExpression":
      return member(node, origins);
    case "TSAsExpression":
    case "TSNonNullExpression":
    case "ParenthesizedExpression":
    case "ChainExpression":
      return dependency(node.expression, origins);
    case "CallExpression":
    case "NewExpression":
      return call(node, origins);
    default:
      return compound(node, origins);
  }
}

// Use provenance hints only after constant resolution fails.
export function dynamicImports(s: Source, program: Oxc.Program): VisitorObject {
  const origins = new Map<string, Origin>();
  const paths = importPaths(program);
  return {
    VariableDeclarator(node) {
      if (!node.init) return;
      const origin = dependency(node.init, origins);
      if (!origin) return;
      if (node.id.type === "Identifier") origins.set(node.id.name, origin);
      if (node.id.type === "ArrayPattern")
        for (const name of node.id.elements)
          if (name?.type === "Identifier") origins.set(name.name, origin);
    },
    ImportExpression(node) {
      s.effects.add("dynamic-import");
      if (node.source.type === "Literal" && typeof node.source.value === "string")
        return s.edge(node.start, node.source.value, "dynamic");
      const specifier = paths(node.source);
      if (specifier) return s.edge(node.start, specifier, "dynamic");
      const origin = dependency(node.source, origins);
      let detail = "non-literal import()";
      if (origin === "argv_bundle")
        detail += " may depend on argv. The snapshot cannot verify the selected bundle.";
      if (origin === "file_url")
        detail += " uses a runtime file URL. Its exact bundle target is unverified.";
      s.issue(node.start, detail, "dynamic_import", origin);
    },
  };
}

export function request(node: Oxc.Expression | null): string | null {
  if (!node) return null;
  if (node.type === "AwaitExpression") return request(node.argument);
  if (node.type === "ImportExpression") return literal(node.source);
  if (
    node.type !== "CallExpression" ||
    node.callee.type !== "Identifier" ||
    node.callee.name !== "require"
  )
    return null;
  return literal(node.arguments[0]);
}

function literal(arg: Oxc.Expression | Oxc.SpreadElement | undefined) {
  if (arg?.type === "Literal" && typeof arg.value === "string") return arg.value;
  return null;
}
