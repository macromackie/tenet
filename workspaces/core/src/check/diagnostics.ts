import { Option, Schema as S } from "effect";

const count = S.Natural.check(S.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER));
export const CheckDiagnostics = S.Struct({
  phaseCount: count,
  phaseDurationMs: count,
  peakTasks: count,
  reports: count,
  compactions: count,
  spills: count,
  retrievals: count,
  cacheReadTokens: count,
  cacheWriteTokens: count,
  partial: S.Boolean,
});
export type CheckDiagnostics = typeof CheckDiagnostics.Type;

export function collected(resumed: boolean, raw?: CheckDiagnostics | null) {
  if (!raw) return {};
  const found = S.decodeUnknownOption(CheckDiagnostics, { onExcessProperty: "error" })(raw);
  if (Option.isNone(found)) return {};
  return { diagnostics: { ...found.value, partial: resumed || found.value.partial } };
}
