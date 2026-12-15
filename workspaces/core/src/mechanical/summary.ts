import { Schema } from "effect";
import { Tool, type Obligation, type Observation } from "../contracts/index.ts";
import type { ObligationAssessment, Progress } from "../evidence/index.ts";
import { Digest } from "../kernel/index.ts";
import { ToolIssue, type Prepared } from "../sandbox/index.ts";

const Details = Schema.Struct({
  workspace_root: Schema.String,
  executable: Schema.NullOr(Schema.String),
  linker: Schema.optionalKey(Schema.String),
  exit_code: Schema.NullOr(Schema.Int),
});

export const NativeExecution = Schema.Struct({
  id: Digest,
  tool: Tool,
  target: Schema.String,
  ...Details.fields,
  reused: Schema.Boolean,
});
export type NativeExecution = typeof NativeExecution.Type;

export function withDetails(
  value: Observation,
  item: Obligation,
  details: Prepared["details"],
  cwd: string,
  exit_code: number,
): Observation {
  const { support } = value;
  if (item.binding.kind !== "native" || support === null) return value;
  const evidence =
    typeof support === "object" && !Array.isArray(support) ? support : { evidence: support };
  return {
    ...value,
    support: {
      ...evidence,
      tool: item.binding.tool,
      target: item.target,
      workspace_root: cwd,
      executable: null,
      ...details,
      exit_code,
    },
  };
}

export function summary(
  item: Obligation,
  result: ObligationAssessment,
): NativeExecution | undefined {
  if (item.binding.kind !== "native") return;
  const {
    id,
    target,
    binding: { tool },
  } = item;
  const trace = "proof" in result ? result.proof.trace : undefined;
  const support = "proof" in result ? result.proof.trace.value.support : result.support;
  if (!Schema.is(Details)(support)) {
    const exit_code = Schema.is(ToolIssue)(support) ? support.exit_code : null;
    return { id, tool, target, workspace_root: target, executable: null, exit_code, reused: false };
  }
  const { workspace_root, executable, linker, exit_code } = support;
  const reused = trace?.reused ?? false;
  const row = { id, tool, target, workspace_root, executable, exit_code, reused };
  return linker ? { ...row, linker } : row;
}

export function progress(event: Progress, native?: NativeExecution) {
  if (!native) return event;
  // The public tenet.event/2 payload accepts only id, outcome and failures.
  return { ...event, ...native, toJSON: () => event };
}
