import { Schema as S, Struct } from "effect";
import { posix } from "node:path";
import { MaintenanceReport, RubricSummary } from "../maintenance/maintenance-report.ts";
import { CheckDiagnostics } from "../checklist/diagnostics.ts";
import { Digest, Path } from "../../snapshot/index.ts";
import {
  SyncPlan,
  Side,
  Health,
  Guide,
  TestTrends,
  ContractInventory,
  exampleClaimId,
  exampleRule,
} from "../../contracts/index.ts";
import {
  RecheckResult,
  RunHandle,
  VerificationCompleteness,
  Gap,
  Spend,
  HistoryCitation,
} from "../evidence/evidence-records.ts";
import { ChecklistRow, Claim, Finding, RunEnd } from "../checklist/checklist-document.ts";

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
  recheck: S.optionalKey(RecheckResult),
  verification: S.optionalKey(VerificationCompleteness),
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
  end: RunEnd,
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
}).check(
  S.makeFilter(
    ({ verification, findings }) =>
      !verification || findings.every((f) => f.status === "unknown" || !!f.comparison),
  ),
);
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

const LatestClaim = S.Struct(
  Struct.pick(Claim.fields, ["id", "row", "clause", "cell", "state", "complete"]),
);
function verifiedExample(claim?: typeof LatestClaim.Type) {
  return (
    claim?.complete &&
    claim.row === exampleRule &&
    claim.cell === "head/head" &&
    (claim.state === "pass" || claim.state === "unchanged")
  );
}
export const StatusReport = S.Struct({
  schema: S.Literal("tenet.status/3"),
  inventory: S.optionalKey(ContractInventory),
  latestClaims: S.optionalKey(S.Array(LatestClaim)),
  edits: S.optionalKey(S.Array(S.Struct({ path: Path, reason: S.NonEmptyString }))),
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
}).check(
  S.makeFilter(({ inventory, latest, fresh, latestClaims = [] }) => {
    if (!inventory) return true;
    const claims = new Map(latestClaims.map((c) => [c.id, c]));
    if (claims.size !== latestClaims.length) return false;
    return inventory.contracts.every(({ id, root, example }) => {
      if (example?.visibility.state !== "verified") return true;
      const key = exampleClaimId("head/head", id, posix.join(root, example.spec.path));
      return (
        !!latest && fresh && key === example.visibility.claim && verifiedExample(claims.get(key))
      );
    });
  }),
);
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
