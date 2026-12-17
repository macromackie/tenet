import { Option, Schema as S } from "effect";

const count = S.Natural.check(S.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER));
// Publication and rendering finish after the report is sealed and belong in CLI spans.
export const PrePublicationDiagnostics = S.Struct({
  capture: S.optionalKey(
    S.Struct({
      elapsedMs: count,
      files: count,
      bytes: count,
      gitCalls: count,
      generatedInputs: count,
    }),
  ),
  analysis: S.optionalKey(
    S.Struct({
      elapsedMs: count,
      parses: count,
      summaryHits: count,
      linkedQueries: count,
      historyReads: count,
    }),
  ),
  native: S.optionalKey(
    S.Struct({
      elapsedMs: count,
      physicalScans: count,
      bindings: count,
      stampChecks: count,
    }),
  ),
  storage: S.optionalKey(
    S.Struct({
      elapsedMs: count,
      archiveLoads: count,
      decodes: count,
      objects: count,
      blake3Bytes: count,
    }),
  ),
  probes: S.optionalKey(
    S.Struct({
      elapsedMs: count,
      completeHits: count,
      deterministicLimitationHits: count,
      launches: count,
      journalCommits: count,
    }),
  ),
  finalization: S.optionalKey(
    S.Struct({
      elapsedMs: count,
      packWrites: count,
      originChecks: count,
      fsyncs: count,
    }),
  ),
});
export type PrePublicationDiagnostics = typeof PrePublicationDiagnostics.Type;
export const CheckDiagnostics = S.Struct({
  prePublication: S.optionalKey(PrePublicationDiagnostics),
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
