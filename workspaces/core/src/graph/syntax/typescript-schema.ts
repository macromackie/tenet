import { Schema } from "effect";
import { Text, Span, FunctionComplexity, Path } from "./file-schema.ts";

const FailureTest = Schema.Struct({
  ...Span.fields,
  predicate: Text,
  identity: Text,
});
export const FailureDispatch = Schema.Struct({
  ...FailureTest.fields,
  provenance: Schema.Array(Schema.Struct({ ...Span.fields, label: Text })),
});
export type FailureDispatch = typeof FailureDispatch.Type;

export const LifecycleSite = Schema.Struct({
  kind: Schema.Literals([
    "acquire-release",
    "scope",
    "fork",
    "retry",
    "catch",
    "finalizer",
    "timeout",
  ]),
  location: Span,
});
export type LifecycleSite = typeof LifecycleSite.Type;

export const OperationProfile = Schema.Struct({
  owner: Schema.String,
  generatorBody: Schema.Boolean,
  location: Span,
  direct: FunctionComplexity,
  nestedCallables: Schema.Natural,
  inclusiveBranches: Schema.Natural,
  inclusiveAwaits: Schema.Natural,
  inclusiveYields: Schema.Natural,
  conditionalSteps: Schema.Natural,
  maxDecisionDepth: Schema.Natural,
  sharedMutableBindings: Schema.Natural,
  lifecycle: Schema.Array(LifecycleSite),
  privateHelpers: Schema.Array(Span),
  transitions: Schema.Array(Schema.String),
});
export type OperationProfile = typeof OperationProfile.Type;

export const Parameter = Schema.Struct({
  ...Span.fields,
  name: Schema.NullOr(Schema.String),
  destructured: Schema.Boolean,
  rest: Schema.Boolean,
  optional: Schema.Boolean,
  hasDefault: Schema.Boolean,
  boolean: Schema.Boolean,
  literalUnion: Schema.Boolean,
  optionLike: Schema.Boolean,
});
export const FunctionShape = Schema.Struct({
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
  override: Schema.Boolean,
  callback: Schema.Boolean,
  comparator: Schema.Boolean,
  generator: Schema.Boolean,
  parameterCount: Schema.Natural,
  parameters: Schema.Array(Parameter),
  contextFirst: Schema.Boolean,
  binaryPrimitive: Schema.Boolean,
  returnsEffect: Schema.Boolean,
});
export const Assertion = Schema.Struct({
  ...Span.fields,
  identity: Schema.String,
  validated: Schema.Boolean,
  kind: Schema.Literals(["as", "angle", "non-null"]),
});
export const ImportUsage = Schema.Struct({
  ...Span.fields,
  specifier: Schema.String,
  imported: Schema.String,
  local: Schema.String,
  typeOnly: Schema.Boolean,
  // An empty list means no direct reads. A bare namespace read consumes "*".
  names: Schema.Array(Schema.String),
  jsonFields: Schema.optionalKey(Schema.Array(Schema.String)),
});
export const ExportUsage = Schema.Struct({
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
export const ModuleUsage = Schema.Struct({
  imports: Schema.Array(ImportUsage),
  exports: Schema.Array(ExportUsage),
});
export type ModuleUsage = typeof ModuleUsage.Type;

const declarations = {
  path: Path,
  functions: Schema.Array(FunctionShape),
  assertions: Schema.Array(Assertion),
  failureTests: Schema.Array(FailureTest),
};
const failures = {
  failureDispatches: Schema.Array(FailureDispatch),
  failureGaps: Schema.Array(Schema.String),
  failureInputs: Schema.Array(Path),
};
const registries = Schema.Array(Registry);
export const Links = Schema.Struct({ ...failures, registries });
export const Local = Schema.Struct({ ...declarations, isolated: Schema.NullOr(Links) });
export const TypeScriptFacts = Schema.Struct({
  ...declarations,
  ...failures,
  moduleUsage: Schema.Struct({ ...ModuleUsage.fields, registries }),
});
export type TypeScriptFacts = typeof TypeScriptFacts.Type;
