import { Effect } from "effect";
import { GraphParseError } from "./errors.ts";
import type * as Oxc from "oxc-parser";
import { Visitor } from "oxc-parser";
import type { GraphIssue } from "./file-schema.ts";
import type { Source } from "./source.ts";
import { dynamicImports } from "./dynamic-imports.ts";
import { isGlobalScript } from "./ast-scan.ts";
import { declarations, methods } from "./ts-declarations.ts";

function imports(s: Source): Oxc.VisitorObject {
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
      s.edge(node.start, node.source.value, "static", true, true);
    },
    TSImportEqualsDeclaration(node) {
      const ref = node.moduleReference;
      if (ref.type !== "TSExternalModuleReference") return;
      const erased = node.importKind === "type";
      s.edge(node.start, ref.expression.value, "require", erased, erased);
    },
  };
}

function calls(s: Source, full: boolean): Oxc.VisitorObject {
  return {
    ...dynamicImports(s),
    CallExpression(node) {
      if (node.callee.type !== "Identifier") return;
      const name = node.callee.name;
      if (name !== "require") return full ? s.effect(name) : undefined;
      const arg = node.arguments[0];
      if (arg?.type === "Literal" && typeof arg.value === "string")
        s.edge(node.start, arg.value, "require");
      else s.issue(node.start, "non-literal require()", "dynamic_import");
    },
  };
}

function effects(s: Source): Oxc.VisitorObject {
  return {
    MemberExpression(node) {
      if (node.object.type === "Identifier") s.effect(node.object.name);
    },
    NewExpression(node) {
      if (node.callee.type === "Identifier") s.effect(node.callee.name);
    },
  };
}

type Extraction = {
  source: Source;
  parsed: ReturnType<typeof Oxc.parseSync>;
  mode: "full" | "metrics" | "imports";
};
export function reportErrors(source: Source, parsed: Extraction["parsed"]) {
  for (const error of parsed.errors)
    source.gap(error.labels[0]?.start ?? 0, "Oxc: " + error.message);
}
export function typescript({ source: s, parsed, mode }: Extraction) {
  return Effect.try({
    try: () => {
      const { program } = parsed;
      reportErrors(s, parsed);
      if (mode !== "imports") new Visitor(declarations(s, program)).visit(program);
      // Keep declaration diagnostics ahead of import diagnostics in the single-pass scan.
      const methodIssues: GraphIssue[] = [];
      if (mode !== "metrics") {
        const extra = mode === "full" ? effects(s) : methods(s, methodIssues);
        new Visitor({ ...imports(s), ...calls(s, mode === "full"), ...extra }).visit(program);
      }
      return {
        program,
        methodIssues,
        globalScript: mode !== "metrics" && isGlobalScript(s.path, program),
      };
    },
    catch: (cause) => new GraphParseError({ message: s.path, cause }),
  });
}
export function unwrap(node: Oxc.Expression): Oxc.Expression {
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
