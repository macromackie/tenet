import { Schema as S } from "effect";
import { placeholder } from "./rubric-explanation.ts";
import { GroundingFailure, RubricReason } from "./rubric-audit.ts";
import { Spend } from "./evidence.ts";
import { Digest } from "../snapshot/index.ts";

export const CriterionId = S.Literals([
  "decision-owner",
  "lifecycle-owner",
  "extension-locality",
  "capability-boundary",
  "durable-test",
  "test-resilience",
  "automation-purpose",
  "policy-relevance",
]);
export type CriterionId = typeof CriterionId.Type;

const text = S.NonEmptyString.check(S.isMaxLength(2048));
export const RubricTask = S.Struct({
  id: Digest,
  criterion: CriterionId,
  subject: text,
  packet: Digest,
  tier: S.Literals(["fast", "decision"]),
});
export type RubricTask = typeof RubricTask.Type;

const shape = S.Union([
  S.Struct({
    kind: S.Literal("judgment"),
    value: S.Literals([0, 1]),
    refs: S.Array(text).check(S.isMinLength(1), S.isMaxLength(16), S.isUnique()),
    reason: text,
    counterexample: text,
  }),
  S.Struct({ kind: S.Literal("gap"), reason: text }),
]);
function explanation(value: string, refs: readonly string[]) {
  return value.isWellFormed() && !placeholder(value, refs);
}
const checked = shape.check(
  S.makeFilter((a) => {
    if (a.kind === "gap") return explanation(a.reason, []);
    return (
      a.refs.length <= 8 && explanation(a.reason, a.refs) && explanation(a.counterexample, a.refs)
    );
  }),
);
export const Answer = Object.assign(checked, { shape });
export type Answer = typeof Answer.Type;

export const Committed = S.Struct({
  task: Digest,
  conversation: S.Natural,
  submission: S.Natural,
  entry: S.Natural,
  answer: shape,
  rejection: S.optionalKey(S.Union([RubricReason, GroundingFailure])),
  spend: S.optionalKey(Spend),
});
export const Unavailable = S.Struct({
  task: Digest,
  reason: RubricReason,
  spend: S.optionalKey(Spend),
});
export const Judgment = S.Union([Committed, Unavailable]);
export type Judgment = typeof Judgment.Type;
