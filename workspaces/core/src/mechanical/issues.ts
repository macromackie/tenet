import { stripVTControlCharacters } from "node:util";
import * as S from "../sandbox/index.ts";
import type * as C from "../contracts/index.ts";
import type * as E from "../evidence/index.ts";
import { unverified } from "./assess.ts";

function head(text: string) {
  const clean = stripVTControlCharacters(text.slice(0, 8192))
    .replace(/[^\P{Cc}\n\t]/gu, " ")
    .trim();
  return new TextDecoder().decode(Buffer.from(clean).subarray(0, 2048), { stream: true });
}

export function launchFailure(out: S.Result) {
  const { code, stderr } = out;
  const launchError =
    /^(?:.*\b(?:spawn|exec(?:ve)?)\b.*\b(?:ENOENT|EACCES)\b|(?:ENOENT|EACCES)\b|.*\bexec: .+: (?:not found|Permission denied)$)/imu;
  if (code !== 126 && code !== 127 && !(code !== 0 && launchError.test(stderr))) return;
  return new S.LaunchFailedError({
    code,
    stderr,
    message: "Tool failed to launch (exit " + code + ")",
  });
}

function kind(error: Error): S.ToolIssue["kind"] | undefined {
  if (error instanceof S.MissingToolError) return "missing_tool";
  if (error instanceof S.MissingRuntimeError) return "missing_runtime";
  if (error instanceof S.AmbiguousToolError) return "ambiguous_tool";
  if (error instanceof S.SandboxUnavailableError) return "isolation_unavailable";
  if (error instanceof S.LaunchFailedError || error instanceof S.SandboxExecError)
    return "launch_failed";
  if (
    error instanceof S.ChangedIdentityError ||
    error instanceof S.SandboxMaterializeError ||
    error instanceof S.SandboxInvalidError
  )
    return "input_unavailable";
  return;
}

export function gap(item: C.Obligation, tool: string, error: Error): E.ObligationAssessment {
  const issue = kind(error);
  if (!issue) return unverified(item.id, error.message);
  const launch = error instanceof S.LaunchFailedError;
  const stderr_head = head(launch ? error.stderr : error.message);
  const exit_code =
    launch || error instanceof S.SandboxUnavailableError ? (error.code ?? null) : null;
  const support: S.ToolIssue = { kind: issue, tool, target: item.target, exit_code, stderr_head };
  const reason = launch ? head(error.message + " " + stderr_head) : stderr_head;
  return { id: item.id, outcome: "unverified", reason: reason || issue, support };
}
