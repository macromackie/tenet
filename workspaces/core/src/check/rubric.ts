import { Schema as S } from "effect";
import { Digest, fingerprint } from "../snapshot/index.ts";
import * as wire from "./assessment.ts";
import { decode } from "./errors.ts";
import { RubricAudit } from "./rubric-audit.ts";

export { CriterionId } from "./assessment.ts";
export type Tier = wire.RubricTask["tier"];
export const mapping = {
  "failure-ownership": ["decision-owner"],
  lifecycle: ["lifecycle-owner"],
  collision: [],
  "runtime-cycle": [],
  capability: ["capability-boundary"],
  "test-curation": ["durable-test", "test-resilience"],
  automation: [],
  policy: ["policy-relevance"],
} satisfies Record<import("./campaigns.ts").CampaignKind, wire.CriterionId[]>;

export const criteria = {
  "decision-owner": {
    question:
      "For the named input and business outcome, do all shown consumers derive the answer from one authority? For 0, cite two independent rules for the same outcome and an input on which they can diverge.",
    evidence:
      "Trace the owner and consumers. Distinct decisions and derived representations may coexist.",
    action: "Derive consumers' answers from one owner of this decision.",
  },
  "lifecycle-owner": {
    question:
      "Who owns this resource from successful acquisition through release? Show success, failure and cancellation paths. For 0, name a path that leaks, double-releases or outlives its scope. A retry alone is insufficient.",
    evidence: "Trace resource lifetime through success, failure and interruption.",
    action: "Bind cleanup to the owner that acquires the resource.",
  },
  "extension-locality": {
    question:
      "For the specified feature, which files must change? Can the owner implement it with only declarative wiring elsewhere? For 0, identify an unrelated decision that must also change.",
    evidence: "Trace registration, catalog and consumer relationships.",
    action: "Keep feature decisions with their feature and leave shared registration declarative.",
  },
  "capability-boundary": {
    question:
      "Can the named external consumer perform this operation through the published interface? For 0, cite an internal dependency the consumer must use and the guarantee that bypass loses.",
    evidence: "Compare internal dependencies with external uses.",
    action: "Give consumers a stable public operation for this capability.",
  },
  "durable-test": {
    question:
      "Which consequential defect does this test catch that the nearest test would miss? Compare the trigger and observable outcome in both tests. For 0, demonstrate equivalent failure detection.",
    evidence: "Compare the test, its nearest coverage and the production behavior.",
    action: "Keep a witness for the consequential failure missing from existing coverage.",
  },
  "test-resilience": {
    question:
      "Name a behavior-preserving refactor. Does this assertion still hold? For 0, show a refactor that breaks the assertion while preserving every promised effect, including externally significant call counts.",
    evidence: "Identify the assertion and the observable guarantee.",
    action: "Assert the observable guarantee independently of implementation details.",
  },
  "automation-purpose": {
    question:
      "Which invocation reaches this artifact and which check exercises the invoked path? If reachability is unresolved, identify the missing caller or verification record.",
    evidence: "Locate invocation and static checks.",
    action: "Connect maintained automation to its consumer and verification job.",
  },
  "policy-relevance": {
    question:
      "Which operation in the matched implementation is constrained by this exact clause? For 0, show why the operation lies outside the clause’s applicability despite matching its scope.",
    evidence: "Relate a clause to the governed implementation.",
    action: "Narrow governance to implementations the requirement constrains.",
  },
} satisfies Record<wire.CriterionId, { question: string; evidence: string; action: string }>;

export const rubric = fingerprint(["tenet.rubric/2", criteria]);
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
export const Judgment = S.Struct({ ...wire.Committed.fields, answer: Answer });
export type Judgment = typeof Judgment.Type;
export const CriterionResult = S.Struct({
  audit: S.optionalKey(RubricAudit),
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
