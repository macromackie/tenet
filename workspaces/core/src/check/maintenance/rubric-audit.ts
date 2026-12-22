import { Schema as S } from "effect";
import { Digest } from "../../snapshot/index.ts";
import { Spend } from "../evidence/evidence-records.ts";

export const RubricEvidenceRole = S.Literals([
  "subject",
  "peer",
  "consumer",
  "clause",
  "test",
  "production",
]);
export type RubricEvidenceRole = typeof RubricEvidenceRole.Type;
const RubricEvidenceRef = S.Struct({ ref: Digest, role: RubricEvidenceRole });

const text = S.NonEmptyString.check(S.isMaxLength(2048));
export const GroundingFailure = S.Literals([
  "placeholder-text",
  "ungrounded-explanation",
  "peer-only-evidence",
  "unmatched-quote",
]);
export const RubricReason = S.Literals([
  "no-provider",
  "authentication",
  "authorization",
  "missing-model",
  "unsupported-effort",
  "unavailable-endpoint",
  "network",
  "budget",
  "deadline",
  "cancelled",
  "invalid-json",
  "unknown-reference",
  "unsupported-answer",
  "missing-evidence",
  "abstained",
]);
export type RubricReason = typeof RubricReason.Type;
const provenance = {
  task: Digest,
  prompt: Digest,
  spend: S.optionalKey(Spend),
};
export const RubricJudgeAudit = S.Union([
  S.Struct({
    ...provenance,
    provider: text,
    model: text,
    effort: text,
    state: S.Literals(["completed", "replayed"]),
    reason: S.Null,
    value: S.Literals([0, 1]),
    rationale: text,
    counterexample: text,
    refs: S.Array(RubricEvidenceRef).check(
      S.isMinLength(1),
      S.isMaxLength(8),
      S.makeFilter((refs) => refs.some((r) => r.role === "subject")),
      S.makeFilter((refs) => new Set(refs.map((r) => r.ref)).size === refs.length),
    ),
  }),
  S.Struct({
    ...provenance,
    provider: S.NullOr(text),
    model: S.NullOr(text),
    effort: S.NullOr(text),
    state: S.Literals(["unavailable", "unattempted", "rejected", "interrupted", "gap"]),
    reason: RubricReason,
    rationale: S.optionalKey(text),
  }),
]).annotate({ identifier: "RubricJudgeAudit" });
export type RubricJudgeAudit = typeof RubricJudgeAudit.Type;

export const RubricAudit = S.Struct({
  rubric: Digest,
  sampler: Digest,
  packet: Digest,
  selection: S.Struct({ rank: S.NullOr(S.Natural), matchedControl: S.NullOr(text) }),
  judge: RubricJudgeAudit,
});
export type RubricAudit = typeof RubricAudit.Type;
