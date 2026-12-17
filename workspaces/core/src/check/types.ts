import { Schema as S } from "effect";
import { MaintenanceReport, RubricSummary } from "./maintenance-report.ts";
import { CheckDiagnostics } from "./diagnostics.ts";
import { Consultation, Delivery } from "./consultations.ts";
import { Digest } from "../snapshot/index.ts";
import { Path } from "../snapshot/index.ts";
import { Cell, Side, PlanRow, Health, Guide, TestTrends } from "../contracts/index.ts";
import { Location, SyncPlan } from "../tools/index.ts";
import {
  RunHandle,
  FindingHandle,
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
  HistoryCitation,
} from "./evidence.ts";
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
  role: S.Literals(["reviewer", "challenger"]),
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
  status: S.Literals(["new", "existing", "unknown"]),
  blocking: S.Boolean,
});
export type Finding = typeof Finding.Type;

export const ChecklistDoc = S.Struct({
  schema: S.Literal("tenet.checklist/2"),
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

export const Counts = S.Struct({
  total: S.Natural,
  pass: S.Natural,
  unchanged: S.Natural,
  unaffected: S.Natural,
  fail: S.Natural,
  inconclusive: S.Natural,
});
export type Counts = typeof Counts.Type;

export const CheckReport = S.Struct({
  schema: S.Literal("tenet.check/3"),
  diagnostics: S.optionalKey(CheckDiagnostics),
  maintenance: S.optionalKey(MaintenanceReport),
  run: RunHandle,
  id: S.String.check(S.isUUID()),
  previous: S.NullOr(RunHandle),
  replayedFrom: S.NullOr(RunHandle),
  scope: S.Literals(["changed", "all"]),
  baseSha: S.NullOr(S.NonEmptyString),
  headSha: S.NullOr(S.NonEmptyString),
  base: Digest,
  head: Digest,
  seed: S.NullOr(Digest),
  plan: Digest,
  policy: S.Struct({ base: Digest, head: Digest }),
  stale: S.Boolean,
  complete: S.Boolean,
  end: S.Literals(["finished", "cancelled", "deadline", "budget", "failed"]),
  rows: S.Array(ChecklistRow),
  claims: S.Array(Claim),
  counts: Counts,
  findings: S.Array(Finding),
  gaps: S.Array(Gap),
  advisories: S.Array(S.NonEmptyString),
  completeness_reason: S.NullOr(S.NonEmptyString),
  probes: S.Struct({
    targets: S.Array(Digest),
    launches: S.Natural,
    hits: S.Natural,
    joins: S.Natural,
    receipts: S.Array(Digest),
  }),
  spend: Spend,
  elapsedMs: S.Natural,
  exit: S.Literals([0, 1, 2, 3, 130]),
});
export type CheckReport = typeof CheckReport.Type;

export const AskReport = S.Struct({
  schema: S.Literal("tenet.ask/2"),
  rubric: S.optionalKey(MaintenanceReport.fields.results),
  run: RunHandle,
  snapshot: Digest,
  target: S.NonEmptyString,
  question: S.NullOr(S.NonEmptyString),
  verdict: CheckReport.fields.exit,
  record: S.NonEmptyString,
  answer: S.NullOr(S.NonEmptyString),
  citations: S.Array(HistoryCitation),
  missing: S.Array(S.NonEmptyString),
  usedModel: S.Boolean,
  spend: Spend,
  exit: S.Literals([0, 2]),
});
export type AskReport = typeof AskReport.Type;

export const SyncReport = S.Struct({
  ...SyncPlan.fields,
  schema: S.Literal("tenet.sync/3"),
  dryRun: S.Boolean,
  outcome: S.Literals(["preview", "blocked", "updated", "unchanged"]),
  exit: S.Literals([0, 1]),
});
export type SyncReport = typeof SyncReport.Type;

export const StatusReport = S.Struct({
  schema: S.Literal("tenet.status/3"),
  rubric: S.optionalKey(RubricSummary),
  snapshot: Digest,
  latest: S.NullOr(RunHandle),
  fresh: S.Boolean,
  health: Health,
  testTrends: S.optionalKey(TestTrends),
  guide: S.NullOr(Guide),
  standards: S.Array(S.NonEmptyString),
  next: S.Array(S.NonEmptyString),
  exit: S.Literals([0, 2]),
});
export type StatusReport = typeof StatusReport.Type;

export const ErrorReport = S.Struct({
  schema: S.Literal("tenet.error/1"),
  code: S.NonEmptyString,
  message: S.NonEmptyString,
  side: S.optionalKey(Side),
  revision: S.optionalKey(S.NonEmptyString),
  path: S.optionalKey(Path),
  hint: S.optionalKey(S.NonEmptyString),
  exit: S.Literals([3, 130]),
});
export type ErrorReport = typeof ErrorReport.Type;
