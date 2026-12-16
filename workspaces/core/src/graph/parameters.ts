import type { ParamPattern, TSType } from "oxc-parser";
import type { Scope } from "./scopes.ts";
import type { Syntax } from "./typescript-facts.ts";

function resolve(type: TSType | undefined, scope: Scope) {
  const seen = new Set<TSType>();
  while (type?.type === "TSTypeReference" && type.typeName.type === "Identifier") {
    const alias = scope.typeAlias(type.typeName.name);
    if (!alias || seen.has(alias)) break;
    seen.add(alias);
    type = alias;
  }
  return type;
}

function flags(type: TSType | undefined, scope: Scope) {
  const resolved = resolve(type, scope);
  const types = resolved?.type === "TSUnionType" ? resolved.types : [resolved];
  const members = types
    .map((t) => resolve(t, scope))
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

function defaultBoolean(node: ParamPattern) {
  return (
    node.type === "AssignmentPattern" &&
    node.right.type === "Literal" &&
    typeof node.right.value === "boolean"
  );
}

export function parameter(param: ParamPattern, scope: Scope, syntax: Syntax) {
  const input = param.type === "TSParameterProperty" ? param.parameter : param;
  const base = input.type === "AssignmentPattern" ? input.left : input;
  const value = base.type === "RestElement" ? base.argument : base;
  const name = value.type === "Identifier" ? value.name : null;
  const { literalUnion, boolean: typed } = flags(base.typeAnnotation?.typeAnnotation, scope);
  const hasDefault = input.type === "AssignmentPattern";
  const boolean = typed || defaultBoolean(input);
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

export function context(node: ParamPattern | undefined) {
  if (node?.type !== "Identifier" || !/^(?:ctx|context)$/u.test(node.name)) return false;
  const type = node.typeAnnotation?.typeAnnotation;
  if (type?.type !== "TSTypeReference") return false;
  const id = type.typeName.type === "TSQualifiedName" ? type.typeName.right : type.typeName;
  return id.type === "Identifier" && /(?:Context|ContextType|Ctx)$/u.test(id.name);
}
