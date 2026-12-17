import { Schema } from "effect";
import { Span, Path, FailureTest, FailureDispatch } from "./decode.ts";

const Parameter = Schema.Struct({
  ...Span.fields,
  name: Schema.NullOr(Schema.String),
  destructured: Schema.Boolean,
  optional: Schema.Boolean,
  hasDefault: Schema.Boolean,
  rest: Schema.Boolean,
  boolean: Schema.Boolean,
  literalUnion: Schema.Boolean,
  optionLike: Schema.Boolean,
});
const FunctionShape = Schema.Struct({
  ...Span.fields,
  name: Schema.String,
  owner: Schema.String,
  factory: Schema.Boolean,
  form: Schema.Literals([
    "declaration",
    "arrow",
    "function",
    "method",
    "constructor",
    "Effect.fn",
    "Effect.fnUntraced",
    "callback",
  ]),
  owned: Schema.Boolean,
  topLevel: Schema.Boolean,
  exported: Schema.Boolean,
  typed: Schema.Boolean,
  generator: Schema.Boolean,
  returnsEffect: Schema.Boolean,
  callback: Schema.Boolean,
  comparator: Schema.Boolean,
  override: Schema.Boolean,
  contextFirst: Schema.Boolean,
  binaryPrimitive: Schema.Boolean,
  parameterCount: Schema.Natural,
  parameters: Schema.Array(Parameter),
});
export const Assertion = Schema.Struct({
  ...Span.fields,
  identity: Schema.String,
  validated: Schema.Boolean,
  kind: Schema.Literals(["as", "angle", "non-null"]),
});
const ImportUsage = Schema.Struct({
  ...Span.fields,
  specifier: Schema.String,
  imported: Schema.String,
  local: Schema.String,
  typeOnly: Schema.Boolean,
  // An empty list means no direct reads. A bare namespace read consumes "*".
  names: Schema.Array(Schema.String),
  jsonFields: Schema.optionalKey(Schema.Array(Schema.String)),
});
const ExportUsage = Schema.Struct({
  ...Span.fields,
  name: Schema.String,
  local: Schema.String,
  specifier: Schema.NullOr(Schema.String),
  imported: Schema.NullOr(Schema.String),
  typeOnly: Schema.Boolean,
});
const Registry = Schema.Struct({
  ...Span.fields,
  name: Schema.String,
  // A dynamic list is unknown. Only a proven empty array establishes absence.
  rules: Schema.NullOr(Schema.Array(Schema.String)),
});
const ModuleUsage = Schema.Struct({
  imports: Schema.Array(ImportUsage),
  exports: Schema.Array(ExportUsage),
  registries: Schema.Array(Registry),
});
const declarations = {
  path: Path,
  functions: Schema.Array(FunctionShape),
  assertions: Schema.Array(Assertion),
  failureTests: Schema.Array(FailureTest),
};
export const Links = Schema.Struct({
  failureDispatches: Schema.Array(FailureDispatch),
  failureGaps: Schema.Array(Schema.String),
  failureInputs: Schema.Array(Path),
  moduleUsage: ModuleUsage,
});
export const Local = Schema.Struct({ ...declarations, isolated: Schema.NullOr(Links) });
export const TypeScriptFacts = Schema.Struct({ ...declarations, ...Links.fields });
export type TypeScriptFacts = typeof TypeScriptFacts.Type;
