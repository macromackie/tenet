import { strict as assert } from "node:assert";
import { Schema as S, Struct } from "effect";
import { Digest, fingerprint } from "../snapshot/index.ts";
import { Batch, ChecklistDoc, CheckReport } from "./types.ts";
import { Choice, Verifier, auditDigest } from "./identity.ts";
import { MaintenanceReport } from "./maintenance-report.ts";
import { Score } from "./score.ts";
import { CriterionId, Committed } from "./assessment.ts";
import { Packet } from "./rubric-evidence.ts";

// Decode historical records only at the archive boundary. Never route new work through them.
const OldBatch = S.Struct({
  ...Struct.omit(Batch.fields, ["effort"]),
  role: S.Literals(["reviewer", "challenger"]),
});
export const StoredChecklist = S.Union([
  ChecklistDoc,
  S.Struct({ ...ChecklistDoc.fields, batches: S.Array(OldBatch) }),
]);
export function archivedChecklist(doc: typeof StoredChecklist.Type): ChecklistDoc {
  return {
    ...doc,
    batches: doc.batches.map((b) =>
      b.role === "worker" ? b : { ...b, role: "worker", effort: "unrecorded" },
    ),
  };
}

export const StoredVerifier = S.Union([
  Verifier,
  S.Struct({
    ...Struct.omit(Verifier.fields, ["worker"]),
    fast: Choice,
    standard: Choice,
    challenger: Choice,
  }),
]);

const OldScore = S.Struct({ ...Score.fields, disputed: S.Natural });
const OldResult = S.Struct({
  criterion: CriterionId,
  subject: S.NonEmptyString,
  value: S.NullOr(S.Literals([0, 1])),
  reason: S.NonEmptyString,
  audit: S.optionalKey(S.Json),
});
const OldMaintenance = S.Struct({
  ...MaintenanceReport.fields,
  score: OldScore,
  results: S.Array(OldResult).check(S.isMaxLength(8)),
});
export type OldMaintenance = typeof OldMaintenance.Type;
const OldReport = S.Struct({ ...CheckReport.fields, maintenance: OldMaintenance });
export const StoredReport = S.Union([CheckReport, OldReport]);
export function archivedReport(value: typeof StoredReport.Type): {
  report: CheckReport;
  legacy?: OldMaintenance;
} {
  if (!S.is(OldReport)(value)) return { report: value };
  const { maintenance: legacy, ...report } = value;
  return { report, legacy };
}

const OldReceipt = S.Struct({
  schema: S.Literal("tenet.maintenance/1"),
  rubric: Digest,
  sampler: Digest,
  snapshot: Digest,
  policy: Digest,
  history: Digest,
  verifier: Digest,
  cohort: Digest,
  tasks: S.Array(Digest).check(S.isUnique(), S.isMaxLength(16)),
  results: S.Array(
    S.Struct({
      ...OldResult.fields,
      judgments: S.Array(Digest).check(S.isUnique(), S.isMaxLength(2)),
    }),
  ).check(S.isMaxLength(8)),
  score: OldScore,
});
const Descriptor = S.Struct({
  criterion: CriterionId,
  subject: S.NonEmptyString,
  packet: Digest,
  tier: S.Literals(["fast", "decision"]),
});

export function historicalAudit(
  archive: {
    read(id: Digest): Uint8Array;
    decode<A>(schema: S.ConstraintDecoder<A>, raw: Uint8Array): A;
    report: CheckReport;
    legacy?: OldMaintenance;
  },
  verifier: Digest,
) {
  const { report, legacy, read, decode } = archive;
  assert(!report.maintenance);
  if (!legacy) return;
  const receipt = decode(OldReceipt, read(legacy.receipt));
  assert.equal(fingerprint(receipt), legacy.receipt);
  assert.equal(receipt.snapshot, report.head);
  assert.equal(receipt.policy, report.policy.head);
  assert.equal(receipt.verifier, verifier);
  assert.equal(report.scope, "all");
  assert.deepEqual(receipt.score, legacy.score);
  assert.equal(receipt.tasks.length, 2 * receipt.results.length);
  assert.equal(receipt.results.length, legacy.results.length);
  read(receipt.history);
  read(legacy.samples);
  for (const [index, item] of receipt.results.entries()) {
    const { judgments, audit, ...recorded } = item;
    const summary: typeof OldResult.Type | undefined = legacy.results[index];
    assert(summary);
    assert.deepEqual(recorded, {
      criterion: summary.criterion,
      subject: summary.subject,
      reason: summary.reason,
      value: summary.value,
    });
    if (!report.replayedFrom) assert.deepEqual(audit, summary.audit);
    const ids = receipt.tasks.slice(index * 2, index * 2 + 2);
    for (const id of ids) {
      const task = decode(Descriptor, read(id));
      const packet = decode(Packet, read(task.packet));
      assert.equal(packet.snapshot, receipt.snapshot);
      assert.equal(packet.rubric, receipt.rubric);
      assert.equal(packet.criterion, item.criterion);
      assert.equal(packet.subject, item.subject);
    }
    for (const id of judgments) assert(ids.includes(decode(Committed, read(id)).task));
  }
  return auditDigest(receipt, legacy.samples);
}
