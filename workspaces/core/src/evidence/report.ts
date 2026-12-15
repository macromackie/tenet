import { Schema } from "effect";
import { Mode, Scope } from "../contracts/index.ts";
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

const identity = { id: Digest, clause: Text, subject: Text, scope: Text };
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

export const CheckReport = Schema.Struct({
  schema: Schema.Literal("tenet.check/1"),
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
  timing: Timing,
  cost_usd: Amount,
});
export type CheckReport = typeof CheckReport.Type;
export const ReportBytes = Schema.fromJsonString(CheckReport);
