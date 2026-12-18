import { Schema as S } from "effect";
import { Digest } from "../snapshot/index.ts";
import type { Judgment, RubricTask } from "./assessment.ts";
import type { Packet } from "./rubric-evidence.ts";
import type { Verifier } from "./identity.ts";
import { Spend } from "./evidence.ts";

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

type JudgeInput = {
  task: RubricTask;
  packet: Packet;
  verifier: Verifier;
  result: Judgment | undefined;
  fallback: RubricReason;
};
function unavailable(
  common: Pick<RubricJudgeAudit, "provider" | "model" | "effort" | "task" | "prompt" | "spend">,
  reason: RubricReason,
): RubricJudgeAudit {
  if (reason === "no-provider")
    return { ...common, provider: null, model: null, effort: null, state: "unavailable", reason };
  if (reason === "deadline" || reason === "cancelled")
    return { ...common, state: "interrupted", reason };
  if (reason === "missing-evidence") return { ...common, state: "gap", reason };
  return { ...common, state: common.spend ? "unavailable" : "unattempted", reason };
}
function spendOf(result?: Judgment) {
  return result?.spend ? { spend: result.spend } : {};
}
export function judgeAudit({
  task,
  packet,
  verifier,
  result,
  fallback,
}: JudgeInput): RubricJudgeAudit {
  const choice = verifier.worker;
  const identity = { provider: choice.provider, model: choice.modelId, effort: choice.effort };
  const common = {
    task: task.id,
    prompt: verifier.skills,
    ...identity,
    ...spendOf(result),
  };
  if (!result || !("answer" in result)) {
    return unavailable(common, result?.reason ?? fallback);
  }
  const { answer, rejection } = result;
  if (answer.kind === "gap") {
    if (S.is(GroundingFailure)(rejection))
      return { ...common, state: "rejected", reason: "unsupported-answer", rationale: rejection };
    if (rejection) return { ...common, state: "rejected", reason: rejection };
    return { ...common, state: "gap", reason: "abstained", rationale: answer.reason };
  }
  const refs = answer.refs.flatMap((id) => {
    const e = packet.excerpts.find((e) => e.ref === id);
    return e?.role ? [{ ref: e.ref, role: e.role }] : [];
  });
  return {
    ...common,
    state: "completed",
    reason: null,
    value: answer.value,
    rationale: answer.reason,
    counterexample: answer.counterexample,
    refs,
  };
}

export function projectResult(result: import("./rubric.ts").CriterionResult, replayed: boolean) {
  const { criterion, subject, value, reason, audit } = result;
  const { judge } = audit;
  if (replayed && judge.state === "completed")
    return {
      criterion,
      subject,
      value,
      reason,
      audit: { ...audit, judge: { ...judge, state: "replayed" as const } },
    };
  return { criterion, subject, value, reason, audit };
}
