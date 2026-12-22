import { Schema as S } from "effect";
import { Timings } from "./diagnostics.ts";
import { Consultation, Delivery } from "../evidence/consultation-records.ts";
import { Digest } from "../../snapshot/index.ts";
import { Cell, PlanRow } from "../../contracts/index.ts";
import { Location } from "../../tools/index.ts";
import {
  RunHandle,
  FindingHandle,
  FindingStatus,
  ComparisonEvidence,
  matchesComparison,
  State,
  Gap,
  Why,
  Origin,
  Part,
  Evidence,
  Decision,
  Proposal,
  OpRecord,
  Spend,
} from "../evidence/evidence-records.ts";

export const ChecklistRow = S.Struct({
  ...PlanRow.fields,
  version: S.Natural,
  state: State,
  activity: S.NullOr(S.NonEmptyString),
  complete: S.Boolean,
  settled: S.Boolean,
  since: S.NullOr(RunHandle),
  why: S.Array(Why),
  findings: S.Array(FindingHandle),
  gaps: S.Array(Gap),
  startedMs: S.optionalKey(S.Natural),
  settledMs: S.optionalKey(S.NullOr(S.Natural)),
  elapsedMs: S.Natural,
});
export type ChecklistRow = typeof ChecklistRow.Type;

export const Claim = S.Struct({
  handle: S.optionalKey(S.String.check(S.isPattern(/^C[1-9][0-9]*$/u))),
  id: Digest,
  row: S.NonEmptyString,
  clause: S.NonEmptyString,
  cell: Cell,
  subjects: Digest,
  version: S.Natural,
  attempt: S.Natural,
  state: State,
  complete: S.Boolean,
  settled: S.Boolean,
  required: S.Array(Digest),
  receipts: S.Array(Digest),
  covered: S.Array(Digest),
  decisions: S.Array(S.NonEmptyString),
  evidence: S.Array(S.NonEmptyString),
  findings: S.Array(FindingHandle),
  gaps: S.Array(Gap),
  origin: S.NullOr(Origin),
  dependencies: S.NullOr(Digest),
  why: S.Array(Why),
});
export type Claim = typeof Claim.Type;

export const Batch = S.Struct({
  id: S.String.check(S.isPattern(/^B[1-9][0-9]*$/u)),
  role: S.Literal("worker"),
  effort: S.NonEmptyString,
  parts: S.Array(Part),
  proposal: S.NullOr(S.NonEmptyString),
  worker: S.String.check(S.isPattern(/^W[1-9][0-9]*$/u)),
  conversation: S.Natural,
  task: S.Natural,
  submission: S.NullOr(S.Natural),
  answer: S.NullOr(S.Natural),
  status: S.Literals(["assigned", "reported", "done", "expired"]),
  reports: S.Array(S.NonEmptyString),
  deadlineMs: S.Natural,
});
export type Batch = typeof Batch.Type;

export const Finding = S.Struct({
  id: FindingHandle,
  fingerprint: Digest,
  rows: S.Array(S.NonEmptyString),
  claims: S.Array(Digest),
  clauses: S.Array(S.NonEmptyString),
  cell: Cell,
  location: S.NullOr(Location),
  subject: S.NonEmptyString,
  code: S.NonEmptyString,
  observed: S.NonEmptyString,
  expected: S.NonEmptyString,
  consequence: S.NonEmptyString,
  guidance: S.NonEmptyString,
  evidence: S.Array(S.NonEmptyString),
  confirmedBy: S.Array(S.NonEmptyString),
  status: FindingStatus,
  comparison: S.optionalKey(ComparisonEvidence),
  addedLine: S.optionalKey(Location.fields.line),
  blocking: S.Boolean,
}).check(S.makeFilter(matchesComparison));
export type Finding = typeof Finding.Type;

export const ChecklistDoc = S.Struct({
  schema: S.Literal("tenet.checklist/2"),
  timings: S.optionalKey(Timings),
  run: RunHandle,
  identity: Digest,
  plan: Digest,
  version: S.Natural,
  phase: S.Literals(["open", "finishing", "closed"]),
  rows: S.Array(ChecklistRow),
  claims: S.Array(Claim),
  batches: S.Array(Batch),
  proposals: S.Array(Proposal),
  decisions: S.Array(Decision),
  evidence: S.Array(Evidence),
  findings: S.Array(Finding),
  consultations: S.optionalKey(S.Array(Consultation)),
  deliveries: S.optionalKey(S.Array(Delivery)),
  operations: S.Array(OpRecord),
  settledProbes: S.Array(
    S.Struct({
      target: Digest,
      object: Digest,
      hit: S.Boolean,
      inherited: S.optionalKey(S.Natural),
    }),
  ),
  gaps: S.Array(Gap),
  activity: S.Struct({
    scope: S.Literals(["changed", "all"]),
    comparison: S.NonEmptyString,
    targets: S.Array(Digest),
    spend: Spend,
    maxUsd: S.Finite.check(S.isGreaterThanOrEqualTo(0)),
    maxTokens: S.Natural,
    deadlineMs: S.Natural,
  }),
});
export type ChecklistDoc = typeof ChecklistDoc.Type;

export const PriorFailure = S.Struct({
  claim: Claim,
  origin: Origin,
  findings: S.Array(Finding),
  decisions: S.Array(Decision),
  proposals: S.Array(Proposal),
  evidence: S.Array(Evidence),
});
export type PriorFailure = typeof PriorFailure.Type;
export const RunEnd = S.Literals(["finished", "cancelled", "deadline", "budget", "failed"]);
