import { Option, Schema as S } from "effect";

const count = S.Natural.check(S.isLessThanOrEqualTo(Number.MAX_SAFE_INTEGER));
// Keep overlapping intervals and attempt details in the sealed checklist. The
// public report schema has a closed set of phase names.
export const RequestTiming = S.Struct({
  role: S.NonEmptyString,
  startedMs: count,
  endedMs: S.NullOr(count),
  conversation: S.NullOr(count),
  entry: S.NullOr(count),
  status: S.Literals(["pending", "settled", "uncertain"]),
});
export const TraceSpan = S.Struct({
  id: S.NonEmptyString,
  parent: S.NullOr(S.NonEmptyString),
  name: S.NonEmptyString,
  startedMs: count,
  endedMs: count,
  conversation: S.optionalKey(count),
  label: S.optionalKey(S.NonEmptyString),
  detail: S.optionalKey(S.NonEmptyString),
  outcome: S.optionalKey(S.NonEmptyString),
});
export type TraceSpan = typeof TraceSpan.Type;
export const Timings = S.Struct({
  reviewMs: count,
  llmMs: count,
  maintenanceMs: count,
  probesMs: count,
  finalizationMs: count,
  requests: S.Array(RequestTiming),
  spans: S.optionalKey(S.Array(TraceSpan)),
});
export type Timings = typeof Timings.Type;
// Publication and rendering finish after the report is sealed and belong in CLI spans.
function phase<const Fields extends readonly string[]>(...fields: Fields) {
  return S.optionalKey(S.Record(S.Literals(["elapsedMs", ...fields]), count));
}
export const PrePublicationDiagnostics = S.Struct({
  capture: phase("files", "bytes", "gitCalls", "generatedInputs"),
  analysis: phase("parses", "summaryHits", "linkedQueries", "historyReads"),
  native: phase("physicalScans", "bindings", "stampChecks"),
  storage: phase("archiveLoads", "decodes", "objects", "blake3Bytes"),
  probes: phase("completeHits", "deterministicLimitationHits", "launches", "journalCommits"),
  finalization: phase("packWrites", "originChecks", "fsyncs"),
});
export type PrePublicationDiagnostics = typeof PrePublicationDiagnostics.Type;
const usd = S.Finite.check(S.isGreaterThanOrEqualTo(0));
const exposure = S.Struct({ tokens: count, usd });
const capacity = S.Struct({ ...exposure.fields, calls: count });
const dimension = S.Literals(["tokens", "usd", "calls", "spawns", "context", "deadline"]);
const role = S.Literals(["coordinator", "worker", "confirmation", "rubric", "ask"]);
const denials = S.Record(dimension, count).annotate({ identifier: "Denials" });
const denial = S.Struct({
  role,
  dimension,
  available: S.optionalKey(capacity),
  protected: S.optionalKey(capacity),
  estimatedInput: S.optionalKey(count),
  requestedOutput: S.optionalKey(count),
  conservative: S.optionalKey(S.Boolean),
});
export const CheckDiagnostics = S.Struct({
  effectiveLimits: S.optionalKey(
    S.Struct({
      maxTokens: count,
      maxUsd: usd,
      maxCalls: count,
      maxSpawns: count,
      maxWallMs: count,
      maxConcurrency: count,
    }),
  ),
  peakPending: S.optionalKey(exposure),
  peakExposure: S.optionalKey(exposure),
  denialsByDimension: S.optionalKey(denials),
  denialsByRole: S.optionalKey(S.Record(role, denials)),
  terminalDenial: S.optionalKey(denial),
  prePublication: S.optionalKey(PrePublicationDiagnostics),
  phaseCount: count,
  phaseDurationMs: count,
  peakTasks: count,
  reports: count,
  lengthTruncations: S.optionalKey(count),
  reportRejections: S.optionalKey(count),
  workerRetries: S.optionalKey(count),
  slowestWorker: S.optionalKey(
    S.Struct({
      batch: S.NonEmptyString,
      label: S.NonEmptyString,
      elapsedMs: count,
      turns: count,
    }),
  ),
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
