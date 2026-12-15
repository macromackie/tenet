import { Schema } from "effect";
import { Advisory, CauseGroup } from "./causes.ts";
import { Native } from "./native.ts";
import { ClauseFilter, Mode, Scope, Side } from "../contracts/index.ts";
import { Digest } from "../kernel/index.ts";
import { Position, Text, Token } from "./decode.ts";

export const Coverage = Schema.Struct({
  applicable: Schema.Natural,
  requested: Schema.Natural,
  holds: Schema.Natural,
  violated: Schema.Natural,
  unverified: Schema.Natural,
  excluded: Schema.Natural,
  reused: Schema.Natural,
});
export type Coverage = typeof Coverage.Type;

const Amount = Schema.Finite.check(Schema.isGreaterThanOrEqualTo(0));
export const Timing = Schema.Struct({
  prepare_ms: Schema.optionalKey(Amount),
  verify_ms: Schema.optionalKey(Amount),
  seal_ms: Schema.optionalKey(Amount),
  total_ms: Amount,
  first_diagnostic_ms: Schema.optionalKey(Amount),
});
export type Timing = typeof Timing.Type;

const diagnostic = {
  severity: Schema.Literals(["error", "warning", "info"]),
  path: Text,
  line: Position,
  column: Position,
  message: Text,
  observed: Text,
  expected: Text,
  consequence: Text,
  guidance: Text,
};
export const Defect = Schema.Struct({ ...diagnostic, anchor: Text, code: Text });
export type Defect = typeof Defect.Type;

const Evidence = Schema.NonEmptyArray(Digest).check(Schema.isUnique());
export const Finding = Schema.Struct({
  id: Token,
  ...diagnostic,
  fingerprint: Digest,
  clause: Text,
  evidence: Evidence,
  by: Text,
  ask: Text.check(Schema.isPattern(/^[^/\s]+\/[^/\s]+$/u)),
});
export type Finding = typeof Finding.Type;

const identity = {
  id: Digest,
  clause: Text,
  subject: Text,
  scope: Text,
  side: Schema.optionalKey(Side),
};
export const Row = Schema.Union([
  Schema.Struct({
    ...identity,
    outcome: Schema.Literals(["holds", "violated"]),
    reused: Schema.Boolean,
    evidence: Evidence,
    reason: Schema.optionalKey(Text),
  }).check(Schema.makeFilter((r) => r.outcome === "violated" || r.reason === undefined)),
  Schema.Struct({
    ...identity,
    outcome: Schema.Literals(["unverified", "excluded"]),
    reason: Text,
    reused: Schema.Literal(false),
    evidence: Schema.Array(Digest).check(Schema.isMaxLength(0)),
  }),
]);
export type Row = typeof Row.Type;

const fields = {
  run: Token,
  snapshot: Digest,
  mode: Mode,
  scope: Scope.check(
    Schema.makeFilter((s) => typeof s === "string" || new Set(s).size === s.length),
  ),
  coverage: Coverage,
  findings: Schema.Array(Finding),
  obligations: Schema.Array(Row),
  complete: Schema.Boolean,
  cost_usd: Amount,
};
export const Provenance = Schema.Struct({
  comparison: Schema.optionalKey(Schema.Literal("head-only")),
  overlay: Schema.optionalKey(Schema.Literal(true)),
  overlay_file: Schema.optionalKey(Text),
  base: Schema.optionalKey(Text),
  clauses: Schema.optionalKey(ClauseFilter),
});
export const CheckReportV2 = Schema.Struct({
  schema: Schema.Literal("tenet.check/2"),
  ...fields,
  ...Provenance.fields,
  completeness_reason: Schema.optionalKey(Text),
  native: Schema.optionalKey(Native),
  exclusions: Schema.Array(
    Schema.Struct({ clause: Text, scope: Text, reason: Text, count: Position }),
  ),
  causes: Schema.Array(CauseGroup),
  advisories: Schema.Array(Advisory),
  timing: Schema.Struct({
    ...Timing.fields,
    prepare_ms: Amount,
    verify_ms: Amount,
    seal_ms: Amount,
  }),
});
const Legacy = Schema.Struct({
  schema: Schema.Literal("tenet.check/1"),
  ...fields,
  timing: Schema.Struct({ total_ms: Amount, first_diagnostic_ms: Schema.optionalKey(Amount) }),
});
export const Archived = Schema.Union([CheckReportV2, Legacy]);
export type Archived = typeof Archived.Type;
export const CheckReport = Archived;
export type CheckReport = Archived;
export const ReportBytes = Schema.fromJsonString(CheckReport);
