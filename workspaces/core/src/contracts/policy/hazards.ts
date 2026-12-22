import { Schema } from "effect";
import type { FileOperations, OperationRef } from "../../graph/index.ts";
import { source } from "./source-kinds.ts";
import { Argv, Relative, Text } from "./policy-values.ts";

const supported = Schema.Literals([
  "eval",
  "dynamic-import",
  "child-process",
  "fs-write",
  "network",
  "raw-sql",
  "unsafe-block",
] satisfies readonly OperationRef["kind"][]);
const primitiveRules: ReadonlySet<string> = new Set([...supported.literals, "ffi"]);

const dotted = /^[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)+$/u;
const qualified =
  /^(?:\.\/)?(?:@[\w-]+\/)?[\w$-]+(?:[./][\w$-]+)*(?:@[\w-]+)?#[a-zA-Z_$][\w$]*(?:\.[a-zA-Z_$][\w$]*)*$/u;
const named = Text.check(Schema.makeFilter((rule) => dotted.test(rule) || qualified.test(rule)));
const HazardRule = Text.check(
  Schema.makeFilter(
    (rule) => primitiveRules.has(rule) || Schema.is(named)(rule) || "Invalid hazard.rule",
  ),
);
type HazardRule = typeof HazardRule.Type;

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

type Site = { operation: OperationRef; file: FileOperations };

export function matchesHazard({ rule, operation, file }: Site & { rule: string }) {
  if (primitiveRules.has(rule)) return operation.kind === rule;
  const name = rule.replace(/^\.\//u, "");
  const [module, symbol] = name.split("#");
  if (!module || !symbol || source.test(module)) return operation.target === name;
  const prefix = module.replace(/^node:/u, "").replaceAll("/", ".");
  const imported = symbol.replace(/^default\./u, "");
  const target = symbol === "default" ? prefix : prefix + "." + imported;
  return (
    operation.target === target &&
    file.calls.some(
      (call) =>
        call.path === operation.path &&
        (call.targetPath !== null || call.symbol.replace(/^default\./u, "") === imported) &&
        call.line === operation.line &&
        call.column === operation.column,
    )
  );
}

export function hazardousOperation({
  hazards,
  operation,
  file,
}: Site & { hazards: readonly Pick<Hazard, "rule">[] }) {
  return (
    operation.kind !== "call" ||
    hazards.some(({ rule }) => matchesHazard({ rule, operation, file }))
  );
}
