import { Effect } from "effect";
import { GraphParseError } from "./errors.ts";
import { Visitor } from "oxc-parser";
import type * as Oxc from "oxc-parser";
import type { Source } from "./source.ts";
import { dynamicImports } from "./dynamic.ts";
import { declarations } from "./ts-declarations.ts";
import type { Scope } from "./scopes.ts";
import type { Syntax } from "./typescript-facts.ts";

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

function calls(s: Source): Oxc.VisitorObject {
  return {
    ...dynamicImports(s),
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

function globalScript(path: string, program: Oxc.Program) {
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

type Extraction = {
  source: Source;
  parsed: ReturnType<typeof Oxc.parseSync>;
  metricsOnly: boolean;
};
export function typescript({ source: s, parsed, metricsOnly }: Extraction) {
  return Effect.try({
    try: () => {
      const { program, errors } = parsed;
      for (const error of errors) s.gap(error.labels[0]?.start ?? 0, "Oxc: " + error.message);
      new Visitor(declarations(s, program)).visit(program);
      if (!metricsOnly) new Visitor({ ...imports(s), ...calls(s) }).visit(program);
      return { program, globalScript: !metricsOnly && globalScript(s.path, program) };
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

type TypeAt = { type: Oxc.TSType | undefined; scope: Scope };
function resolve({ type, scope }: TypeAt) {
  const seen = new Set<Oxc.TSType>();
  while (type?.type === "TSTypeReference" && type.typeName.type === "Identifier") {
    const alias = scope.typeAlias(type.typeName.name);
    if (!alias || seen.has(alias)) break;
    seen.add(alias);
    type = alias;
  }
  return type;
}

function flags({ type, scope }: TypeAt) {
  const resolved = resolve({ type, scope });
  const types = resolved?.type === "TSUnionType" ? resolved.types : [resolved];
  const members = types
    .map((t) => resolve({ type: t, scope }))
    .filter((t) => t && t.type !== "TSUndefinedKeyword" && t.type !== "TSNullKeyword");
  const boolean =
    members.length > 0 &&
    members.every(
      (t) =>
        t?.type === "TSBooleanKeyword" ||
        (t?.type === "TSLiteralType" &&
          t.literal.type === "Literal" &&
          typeof t.literal.value === "boolean"),
    );
  return {
    boolean,
    literalUnion: members.length > 1 && members.every((t) => t?.type === "TSLiteralType"),
  };
}

function booleanDefault(node: Oxc.ParamPattern) {
  const right = node.type === "AssignmentPattern" ? node.right : null;
  return right?.type === "Literal" && typeof right.value === "boolean";
}
type Parameter = { param: Oxc.ParamPattern; scope: Scope; syntax: Syntax };
export function parameter({ param, scope, syntax }: Parameter) {
  const input = param.type === "TSParameterProperty" ? param.parameter : param;
  const base = input.type === "AssignmentPattern" ? input.left : input;
  const value = base.type === "RestElement" ? base.argument : base;
  const name = value.type === "Identifier" ? value.name : null;
  const type = base.typeAnnotation?.typeAnnotation;
  const { literalUnion, boolean: typed } = flags({ type, scope });
  const hasDefault = input.type === "AssignmentPattern";
  const boolean = typed || booleanDefault(input);
  const optionLike =
    boolean ||
    (literalUnion && /^(?:mode|lock|retry|strategy|policy|flag|format|order)$/iu.test(name ?? ""));
  return {
    ...syntax.source.at(param.start),
    name,
    destructured: value.type !== "Identifier",
    rest: base.type === "RestElement",
    optional: !!base.optional,
    hasDefault,
    boolean,
    literalUnion,
    optionLike,
  };
}

export function context(node: Oxc.ParamPattern | undefined) {
  if (node?.type !== "Identifier" || !/^(?:ctx|context)$/u.test(node.name)) return false;
  const type = node.typeAnnotation?.typeAnnotation;
  if (type?.type !== "TSTypeReference") return false;
  const id = type.typeName.type === "TSQualifiedName" ? type.typeName.right : type.typeName;
  return id.type === "Identifier" && /(?:Context|ContextType|Ctx)$/u.test(id.name);
}
