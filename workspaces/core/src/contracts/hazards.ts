import { Schema } from "effect";
import type { OperationRef } from "../graph/index.ts";
import { Argv, Relative, Text } from "./validate.ts";

const supported = Schema.Literals([
  "eval",
  "dynamic-import",
  "child-process",
  "fs-write",
  "network",
  "raw-sql",
  "unsafe-block",
] satisfies readonly OperationRef["kind"][]);
export const SUPPORTED_HAZARD_OPERATION_RULES: ReadonlySet<typeof supported.Type> = new Set(
  supported.literals,
);
export const primitiveRules: ReadonlySet<string> = new Set([...supported.literals, "ffi"]);

const dotted = /^[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)+$/u;
const qualified =
  /^(?:\.\/)?(?:@[\w-]+\/)?[\w$-]+(?:[./][\w$-]+)*(?:@[\w-]+)?#[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*$/u;
const named = Text.check(Schema.makeFilter((rule) => dotted.test(rule) || qualified.test(rule)));
export const HazardRule = Text.check(
  Schema.makeFilter(
    (rule) => primitiveRules.has(rule) || Schema.is(named)(rule) || "Invalid hazard.rule",
  ),
);
export type HazardRule = typeof HazardRule.Type;

export function isHazardRuleMechanicallySupported(rule: HazardRule) {
  return Schema.is(supported)(rule) || Schema.is(named)(rule);
}

export const Hazard = Schema.Struct({
  id: Text,
  path: Relative,
  rule: HazardRule,
  owner: Text,
  entry: Relative,
  reason: Text,
  removal: Text,
  tests: Schema.optionalKey(Schema.Struct({ containment: Argv, failure: Argv })),
});
export type Hazard = typeof Hazard.Type;
