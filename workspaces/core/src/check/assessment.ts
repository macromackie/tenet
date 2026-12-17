import { Schema as S } from "effect";
import { RubricReason } from "./rubric-audit.ts";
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
const copied =
  /^(?:positive evidence|failed guarantee|a plausible failure\b.*|a specific witnessed failure|which required evidence is missing|exact excerpt ref)$/iu;
function explanation(value: string, refs: readonly string[]) {
  const prose = value
    .trim()
    .replace(/\s+/gu, " ")
    .replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu, "");
  if (!prose.isWellFormed() || copied.test(prose) || refs.includes(prose)) return false;
  return /\p{L}/u.test(prose.replace(/\b(?:b3:[\da-f]+|[\da-f]{16,}|[a-z]+\d+)\b/giu, ""));
}
export const Answer = shape.check(
  S.makeFilter((a) => {
    if (a.kind === "gap") return explanation(a.reason, []);
    return (
      a.refs.length <= 8 && explanation(a.reason, a.refs) && explanation(a.counterexample, a.refs)
    );
  }),
);
export type Answer = typeof Answer.Type;

export const Committed = S.Struct({
  task: Digest,
  conversation: S.Natural,
  submission: S.Natural,
  entry: S.Natural,
  answer: shape,
  rejection: S.optionalKey(RubricReason),
  spend: S.optionalKey(Spend),
});
export const Unavailable = S.Struct({
  task: Digest,
  reason: RubricReason,
  spend: S.optionalKey(Spend),
});
export const Judgment = S.Union([Committed, Unavailable]);
export type Judgment = typeof Judgment.Type;
