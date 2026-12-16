import { strict as assert } from "node:assert";
import { Schema } from "effect";
import { type Digest, fingerprint } from "../snapshot/index.ts";
import {
  auditDigest,
  MaintenanceReceipt,
  RubricPacket,
  RubricTask,
  Judgment,
  settle,
  CheckReport,
  RunManifest,
  compareMaintenance,
} from "../check/index.ts";
import { decode, published, line } from "./report.ts";
import { get, put } from "./objects.ts";
import type { Store } from "./sqlite.ts";

type Read = (id: Digest) => Uint8Array;
const Descriptor = Schema.Struct({
  criterion: RubricTask.fields.criterion,
  subject: RubricTask.fields.subject,
  packet: RubricTask.fields.packet,
  tier: RubricTask.fields.tier,
});

function verifyResults(read: Read, receipt: MaintenanceReceipt) {
  for (const [index, result] of receipt.results.entries()) {
    const pair = receipt.tasks.slice(2 * index, 2 * index + 2);
    const judgments = result.judgments.map((id) => decode(Judgment, read(id)));
    const votes = new Map(judgments.map((j) => [j.task, j.answer]));
    assert.equal(votes.size, judgments.length);
    assert(judgments.every((j) => pair.includes(j.task)));
    const tasks = pair.map((id) => decode(Descriptor, read(id)));
    const [fast, decision] = tasks;
    assert(fast && decision && fast.tier === "fast" && decision.tier === "decision");
    assert.equal(fast.packet, decision.packet);
    const packet = decode(RubricPacket, read(fast.packet));
    assert.equal(packet.snapshot, receipt.snapshot);
    assert.equal(packet.rubric, receipt.rubric);
    for (const item of [...tasks, packet]) {
      assert.equal(item.criterion, result.criterion);
      assert.equal(item.subject, result.subject);
    }
    for (const answer of votes.values()) {
      if (answer.kind === "judgment")
        assert(answer.refs.every((ref) => packet.excerpts.some((e) => e.ref === ref)));
    }
    const [left, right] = pair.map((id) => votes.get(id));
    const outcome = settle(left, right);
    assert.equal(result.value, outcome.value);
    if (outcome.value !== 0) assert.equal(result.reason, outcome.reason);
  }
}

// Keep the compared evidence verifiable after the original run ages out of retention.
export function storeComparison(s: Store, report: CheckReport) {
  const trend = report.maintenance?.trend;
  if (!trend) return;
  const prior = published(s, trend.run);
  assert.equal(prior.manifest, trend.seal);
  assert(prior.report.maintenance);
  assert.equal(put(s, line(prior.seal)), trend.seal);
  assert.equal(put(s, line(prior.report)), prior.seal.report);
  const receipt = prior.report.maintenance.receipt;
  assert.equal(put(s, get(s, receipt)), receipt);
}

export function verifyAudit(read: Read, report: CheckReport, verifier: Digest) {
  const summary = report.maintenance;
  if (!summary) return;
  assert.equal(report.scope, "all");
  const receipt = decode(MaintenanceReceipt, read(summary.receipt));
  assert.equal(receipt.snapshot, report.head);
  assert.equal(receipt.policy, report.policy.head);
  assert.equal(receipt.verifier, verifier);
  assert.deepEqual(receipt.score, summary.score);
  assert.deepEqual(
    receipt.results.map(({ criterion, subject, value, reason }) => ({
      criterion,
      subject,
      value,
      reason,
    })),
    summary.results,
  );
  assert.equal(fingerprint(receipt), summary.receipt);
  assert(receipt.history);
  read(receipt.history);
  read(summary.samples);
  verifyResults(read, receipt);
  if (summary.trend) {
    const { run, seal } = summary.trend;
    const prior = decode(RunManifest, read(seal));
    const baseline = decode(CheckReport, read(prior.report));
    assert(prior.run === run && baseline.run === run && baseline.id === prior.id);
    assert(baseline.maintenance && baseline.scope === "all" && !baseline.stale);
    assert.equal(baseline.end, "finished");
    const digest = baseline.maintenance.receipt;
    assert(prior.objects.includes(digest));
    const before = decode(MaintenanceReceipt, read(digest));
    assert.deepEqual(
      summary.trend,
      compareMaintenance(receipt, [{ run, seal, receipt: before, verified: true, scope: "all" }]),
    );
  }
  return auditDigest(receipt, summary.samples);
}
