import { Schema as S } from "effect";
import { Digest, fingerprint } from "../snapshot/index.ts";
import * as wire from "./assessment.ts";
import { decode } from "./errors.ts";

export { CriterionId } from "./assessment.ts";
export type Tier = wire.RubricTask["tier"];
export const criteria = {
  "decision-owner": {
    question: "Does one identifiable owner determine the sampled business decision?",
    evidence:
      "Trace the owner and consumers. Distinct decisions and derived representations may coexist.",
    action: "Derive consumers' answers from one owner of this decision.",
  },
  "lifecycle-owner": {
    question: "Does the same owner coordinate acquisition, termination and cleanup?",
    evidence: "Trace resource lifetime through success, failure and interruption.",
    action: "Bind cleanup to the owner that acquires the resource.",
  },
  "extension-locality": {
    question: "Can the representative feature be added without editing unrelated decision owners?",
    evidence: "Trace registration, catalog and consumer relationships.",
    action: "Keep feature decisions with their feature and leave shared registration declarative.",
  },
  "capability-boundary": {
    question: "Does the sampled capability expose a coherent boundary to its consumers?",
    evidence: "Compare internal dependencies with external uses.",
    action: "Give consumers a stable public operation for this capability.",
  },
  "durable-test": {
    question:
      "Does the retained test protect a consequential behavior missed by its nearest existing coverage?",
    evidence: "Compare the test, its nearest coverage and the production behavior.",
    action: "Keep a witness for the consequential failure missing from existing coverage.",
  },
  "test-resilience": {
    question: "Would a behavior-preserving implementation change leave the assertion valid?",
    evidence: "Identify the assertion and the observable guarantee.",
    action: "Assert the observable guarantee independently of implementation details.",
  },
  "automation-purpose": {
    question: "Does the maintained automation have a concrete consumer and verification path?",
    evidence: "Locate invocation and static checks.",
    action: "Connect maintained automation to its consumer and verification job.",
  },
  "policy-relevance": {
    question: "Does the governing requirement genuinely constrain this subject?",
    evidence: "Relate a clause to the governed implementation.",
    action: "Narrow governance to implementations the requirement constrains.",
  },
} satisfies Record<wire.CriterionId, { question: string; evidence: string; action: string }>;

export const rubric = fingerprint(["tenet.rubric/1", criteria]);
export const text = S.NonEmptyString.check(
  S.isMaxLength(2048),
  S.makeFilter((s) => !!s.trim() && s.isWellFormed()),
);
const valid = S.is(text);
export const RubricTask = wire.RubricTask.check(S.makeFilter((t) => valid(t.subject)));
export type RubricTask = typeof RubricTask.Type;

function supported(a: wire.Answer) {
  if (!valid(a.reason)) return false;
  if (a.kind === "gap") return true;
  return valid(a.counterexample) && a.refs.every(valid);
}
export const Answer = wire.Answer.check(S.makeFilter(supported));
export type Answer = typeof Answer.Type;
export const Judgment = S.Struct({ ...wire.Judgment.fields, answer: Answer });
export type Judgment = typeof Judgment.Type;
export const CriterionResult = S.Struct({
  criterion: wire.CriterionId,
  subject: text,
  value: S.NullOr(S.Literals([0, 1])),
  reason: text,
  judgments: S.Array(Digest).check(S.isMaxLength(2), S.isUnique()),
}).check(S.makeFilter((r) => r.value === null || r.judgments.length === 2));
export type CriterionResult = typeof CriterionResult.Type;

export const decodeAnswer = (raw: unknown) => decode(Answer, raw);
export const decodeTask = (raw: unknown) => decode(RubricTask, raw);
export const decodeJudgment = (raw: unknown) => decode(Judgment, raw);
export const decodeResult = (raw: unknown) => decode(CriterionResult, raw);
