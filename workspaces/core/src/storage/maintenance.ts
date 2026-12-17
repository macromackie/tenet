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
  Verifier,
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

const Samples = Schema.Array(
  Schema.Struct({
    criterion: RubricTask.fields.criterion,
    subject: Schema.NullOr(Schema.String),
    rank: Schema.Natural,
    matchedControl: Schema.NullOr(Schema.String),
    population: Schema.Array(Schema.String),
    control: Schema.Boolean,
    rationale: Schema.String,
    exclusions: Schema.Array(Schema.String),
    ineligible: Schema.Array(Schema.String),
    previouslySampled: Schema.Array(Schema.String),
  }),
);
function verifyTiers({
  tasks,
  verifier,
  packet,
  judgments,
  audit,
  disputed,
}: {
  tasks: (typeof Descriptor.Type)[];
  verifier: Verifier;
  packet: RubricPacket;
  judgments: Judgment[];
  audit: import("../check/index.ts").RubricAudit;
  disputed: boolean;
}) {
  for (const task of tasks) {
    const id = fingerprint(task);
    const tier: import("../check/index.ts").RubricTierAudit = audit[task.tier];
    const vote = judgments.find((j) => j.task === id);
    assert.equal(tier.task, id);
    if (vote && "answer" in vote) {
      assert(!vote.rejection || vote.answer.kind === "gap");
      assert(RubricPacket.supports(packet, vote.answer));
    }
    assert(vote || !("value" in tier));
    const input: Judgment = vote ?? {
      task: id,
      reason: tier.reason && tier.reason !== "disagreement" ? tier.reason : "abstained",
      ...(tier.spend ? { spend: tier.spend } : {}),
    };
    assert.deepEqual(
      tier,
      MaintenanceReceipt.tierAudit({
        task: { ...task, id },
        verifier,
        packet,
        result: input,
        fallback: "no-provider",
        disputed,
      }),
    );
  }
}
function votesFor(judgments: Judgment[], pair: Digest[]) {
  const votes = new Map(
    judgments.map((j) => {
      assert("answer" in j);
      return [j.task, j.answer] as const;
    }),
  );
  assert.equal(votes.size, judgments.length);
  assert(judgments.every((j) => pair.includes(j.task)));
  return votes;
}

function verifyReferences(votes: ReturnType<typeof votesFor>, packet: RubricPacket) {
  for (const answer of votes.values()) {
    if (answer.kind === "judgment")
      assert(answer.refs.every((ref) => packet.excerpts.some((e) => e.ref === ref)));
  }
}
function verifyResults(read: Read, receipt: MaintenanceReceipt, samples: Digest) {
  const current = MaintenanceReceipt.compatible(receipt);
  const selection = current ? decode(Samples, read(samples)) : [];
  const verifier = decode(Verifier, read(receipt.verifier));
  for (const [index, result] of receipt.results.entries()) {
    const pair = receipt.tasks.slice(2 * index, 2 * index + 2);
    const judgments = result.judgments.map((id) => decode(Judgment, read(id)));
    const votes = votesFor(judgments, pair);
    const tasks = pair.map((id) => decode(Descriptor, read(id)));
    const [fast, decision] = tasks;
    assert(fast && decision);
    assert.equal(fast.tier, "fast");
    assert.equal(decision.tier, "decision");
    assert.equal(fast.packet, decision.packet);
    const packet = decode(RubricPacket, read(fast.packet));
    assert.equal(packet.snapshot, receipt.snapshot);
    assert.equal(packet.rubric, receipt.rubric);
    for (const item of [...tasks, packet]) {
      assert.equal(item.criterion, result.criterion);
      assert.equal(item.subject, result.subject);
    }
    verifyReferences(votes, packet);
    const [left, right] = pair.map((id) => votes.get(id));
    const outcome = settle(left, right);
    if (current) {
      const { audit } = result;
      assert(audit);
      assert.equal(audit.rubric, receipt.rubric);
      assert.equal(audit.sampler, receipt.sampler);
      assert.equal(audit.packet, fast.packet);
      const sample = selection.find((s) => s.criterion === result.criterion);
      assert(sample && sample.subject === result.subject);
      assert.deepEqual(audit.selection, {
        rank: sample.rank || null,
        matchedControl: sample.matchedControl,
      });
      verifyTiers({
        tasks,
        verifier,
        packet,
        judgments,
        audit,
        disputed: outcome.reason === "Disputed",
      });
    }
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
    receipt.results.map((result) =>
      MaintenanceReceipt.projectResult(result, !!report.replayedFrom),
    ),
    summary.results,
  );
  assert.equal(fingerprint(receipt), summary.receipt);
  assert(receipt.history);
  read(receipt.history);
  read(summary.samples);
  verifyResults(read, receipt, summary.samples);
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
