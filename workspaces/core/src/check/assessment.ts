import { Schema as S } from "effect";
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

export const Answer = S.Union([
  S.Struct({
    kind: S.Literal("judgment"),
    value: S.Literals([0, 1]),
    refs: S.Array(text).check(S.isMinLength(1), S.isMaxLength(16), S.isUnique()),
    reason: text,
    counterexample: text,
  }),
  S.Struct({ kind: S.Literal("gap"), reason: text }),
]);
export type Answer = typeof Answer.Type;

export const Judgment = S.Struct({
  task: Digest,
  conversation: S.Natural,
  submission: S.Natural,
  entry: S.Natural,
  answer: Answer,
});
export type Judgment = typeof Judgment.Type;
