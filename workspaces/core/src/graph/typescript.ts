import { Effect } from "effect";
import { GraphParseError } from "./errors.ts";
import { parseSync, Visitor, type Expression, type Program, type VisitorObject } from "oxc-parser";
import type { Source } from "./source.ts";
import { declarations } from "./ts-declarations.ts";
export { bindings, exportName, directNames } from "./patterns.ts";

function imports(s: Source): VisitorObject {
  return {
    ImportDeclaration(node) {
      const types = node.specifiers.every(
        (spec) => spec.type === "ImportSpecifier" && spec.importKind === "type",
      );
      s.edge(
        node.start,
        node.source.value,
        "static",
        node.importKind === "type" || (node.specifiers.length > 0 && types),
        node.importKind === "type",
        node.specifiers.length ? {} : { sideEffectOnly: true },
      );
    },
    ExportNamedDeclaration(node) {
      if (!node.source) return;
      const types =
        node.specifiers.length > 0 && node.specifiers.every((spec) => spec.exportKind === "type");
      s.edge(
        node.start,
        node.source.value,
        "reexport",
        node.exportKind === "type" || types,
        node.exportKind === "type",
      );
    },
    ExportAllDeclaration(node) {
      const erased = node.exportKind === "type";
      s.edge(node.start, node.source.value, "reexport", erased, erased);
    },
    TSImportType(node) {
      s.edge(node.start, node.source.value, "static", true);
    },
    TSImportEqualsDeclaration(node) {
      if (node.moduleReference.type === "TSExternalModuleReference") {
        s.edge(
          node.start,
          node.moduleReference.expression.value,
          "require",
          node.importKind === "type",
          node.importKind === "type",
        );
      }
    },
  };
}

function calls(s: Source): VisitorObject {
  return {
    ImportExpression(node) {
      s.effects.add("dynamic-import");
      if (node.source.type === "Literal" && typeof node.source.value === "string") {
        s.edge(node.start, node.source.value, "dynamic");
      } else s.issue(node.start, "non-literal import()", "dynamic_import");
    },
    CallExpression(node) {
      if (node.callee.type !== "Identifier") return;
      const name = node.callee.name;
      if (name !== "require") return s.effect(name);
      const arg = node.arguments[0];
      if (arg?.type === "Literal" && typeof arg.value === "string")
        s.edge(node.start, arg.value, "require");
      else s.issue(node.start, "non-literal require()", "dynamic_import");
    },
    MemberExpression(node) {
      if (node.object.type === "Identifier") s.effect(node.object.name);
    },
    NewExpression(node) {
      if (node.callee.type === "Identifier") s.effect(node.callee.name);
    },
  };
}

function globalScript(path: string, program: Program) {
  if (!program.body.length || /\.[cm][jt]s$/u.test(path)) return false;
  const external = program.body.some(
    (node) =>
      node.type === "ImportDeclaration" ||
      node.type === "TSImportEqualsDeclaration" ||
      node.type === "TSExportAssignment" ||
      node.type.startsWith("Export"),
  );
  if (external) return false;
  if (!path.endsWith(".d.ts")) return true;
  return program.body.some(
    (node) => node.type !== "TSModuleDeclaration" || node.id.type !== "Literal",
  );
}

export function typescript(s: Source) {
  return Effect.try({
    try: () => extract(s),
    catch: (cause) => new GraphParseError({ message: s.path, cause }),
  });
}

function extract(s: Source) {
  const { program, errors } = parseSync(s.path, s.text);
  for (const error of errors) s.gap(error.labels[0]?.start ?? 0, "Oxc: " + error.message);
  new Visitor(declarations(s, program)).visit(program);
  new Visitor({ ...imports(s), ...calls(s) }).visit(program);
  return { program, errors, globalScript: globalScript(s.path, program) };
}

export function unwrap(node: Expression): Expression {
  switch (node.type) {
    case "SequenceExpression": {
      const last = node.expressions.at(-1);
      return last ? unwrap(last) : node;
    }
    case "ChainExpression":
    case "ParenthesizedExpression":
    case "TSNonNullExpression":
    case "TSAsExpression":
    case "TSSatisfiesExpression":
    case "TSTypeAssertion":
      return unwrap(node.expression);
    default:
      return node;
  }
}
