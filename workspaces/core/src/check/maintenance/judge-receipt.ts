import type { CriterionResult } from "./criteria.ts";
import { Schema as S } from "effect";
import type { Judgment, RubricTask } from "./assessment.ts";
import type { Packet } from "./rubric-grounding.ts";
import type { Verifier } from "../evidence/verifier.ts";
import { type RubricJudgeAudit, type RubricReason, GroundingFailure } from "./rubric-audit.ts";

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

export function projectResult(result: CriterionResult, replayed: boolean) {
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
