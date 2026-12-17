import { strict as assert } from "node:assert";
import { Schema, Struct } from "effect";
import { type Digest, fingerprint } from "../snapshot/index.ts";
import type { Menu } from "../tools/index.ts";
import { auditDigest, Verifier, identity, frozenDigest } from "./identity.ts";
import { MaintenanceReceipt, compareMaintenance } from "./maintenance.ts";
import { Packet } from "./rubric-evidence.ts";
import { RubricTask, Judgment } from "./assessment.ts";
import { tierAudit, projectResult, type RubricAudit } from "./rubric-audit.ts";
import { settle } from "./score.ts";
import { RunManifest, records } from "./history.ts";
import { CheckReport } from "./types.ts";
import { DependencyManifest, Roots, claimRoot } from "./dependencies.ts";
import { Proofs } from "./finalize.ts";

type Read = (id: Digest) => Uint8Array;
type Decoder = <A>(schema: Schema.ConstraintDecoder<A>, raw: Uint8Array) => A;
type Archive = { read: Read; decode: Decoder; report: CheckReport; seal: RunManifest; menu: Menu };
const Descriptor = Schema.Struct(Struct.omit(RubricTask.fields, ["id"]));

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
  packet: Packet;
  judgments: Judgment[];
  audit: RubricAudit;
  disputed: boolean;
}) {
  for (const task of tasks) {
    const id = fingerprint(task);
    const tier = audit[task.tier];
    const vote = judgments.find((j) => j.task === id);
    assert.equal(tier.task, id);
    if (vote && "answer" in vote) {
      assert(!vote.rejection || vote.answer.kind === "gap");
      assert(Packet.supports(packet, vote.answer));
    }
    assert(vote || !("value" in tier));
    const input: Judgment = vote ?? {
      task: id,
      reason: tier.reason && tier.reason !== "disagreement" ? tier.reason : "abstained",
      ...(tier.spend ? { spend: tier.spend } : {}),
    };
    assert.deepEqual(
      tier,
      tierAudit({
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
function votesFor({ judgments, pair }: { judgments: Judgment[]; pair: Digest[] }) {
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

function verifyReferences({
  votes,
  packet,
}: {
  votes: ReturnType<typeof votesFor>;
  packet: Packet;
}) {
  const known = new Set<string>(packet.excerpts.map((e) => e.ref));
  for (const answer of votes.values())
    if (answer.kind === "judgment") assert(answer.refs.every((ref) => known.has(ref)));
}
type Results = { archive: Archive; receipt: MaintenanceReceipt; samples: Digest };
function verifyResults({ archive: { read, decode }, receipt, samples }: Results) {
  const current = MaintenanceReceipt.compatible(receipt);
  const selection = current ? decode(Samples, read(samples)) : [];
  const verifier = decode(Verifier, read(receipt.verifier));
  for (const [index, result] of receipt.results.entries()) {
    const pair = receipt.tasks.slice(2 * index, 2 * index + 2);
    const judgments = result.judgments.map((id) => decode(Judgment, read(id)));
    const votes = votesFor({ judgments, pair });
    const tasks = pair.map((id) => decode(Descriptor, read(id)));
    const [fast, decision] = tasks;
    assert(fast && decision);
    assert.equal(fast.tier, "fast");
    assert.equal(decision.tier, "decision");
    assert.equal(fast.packet, decision.packet);
    const packet = decode(Packet, read(fast.packet));
    assert.equal(packet.snapshot, receipt.snapshot);
    assert.equal(packet.rubric, receipt.rubric);
    for (const item of [...tasks, packet]) {
      assert.equal(item.criterion, result.criterion);
      assert.equal(item.subject, result.subject);
    }
    verifyReferences({ votes, packet });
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

function verifyAudit({ archive, verifier }: { archive: Archive; verifier: Digest }) {
  const { read, decode, report } = archive;
  const summary = report.maintenance;
  if (!summary) return;
  assert.equal(report.scope, "all");
  const receipt = decode(MaintenanceReceipt, read(summary.receipt));
  assert.equal(receipt.snapshot, report.head);
  assert.equal(receipt.policy, report.policy.head);
  assert.equal(receipt.verifier, verifier);
  assert.deepEqual(receipt.score, summary.score);
  assert.deepEqual(
    receipt.results.map((result) => projectResult(result, !!report.replayedFrom)),
    summary.results,
  );
  assert.equal(fingerprint(receipt), summary.receipt);
  assert(receipt.history);
  read(receipt.history);
  read(summary.samples);
  verifyResults({ archive, receipt, samples: summary.samples });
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

export function verifyInputs(archive: Archive) {
  const { read, decode, seal: m, report: r, menu } = archive;
  const proofs = decode(Proofs, read(m.proofs));
  assert.deepEqual(proofs.policy, m.policy);
  assert(
    proofs.base === m.base &&
      proofs.head === m.head &&
      proofs.seed === m.seed &&
      proofs.trust === m.trust,
  );
  const verifier = decode(Verifier, read(proofs.verifier));
  assert.equal(verifier.trust, m.trust);
  const audit = verifyAudit({ archive, verifier: proofs.verifier });
  const request = frozenDigest(r, menu, verifier, proofs.limits, audit);
  assert.equal(request, m.requestDigest);
  assert(
    [identity(request, true), identity(request, false)].includes(m.identity),
    "Unbound request",
  );
  if (r.spend.requests) assert(m.pi.length, "Missing trajectory");
  if (m.packet) read(m.packet);
  assert.equal(decode(records.policy, read(m.policy.base)).digest, r.policy.base);
  assert.equal(decode(records.policy, read(m.policy.head)).digest, r.policy.head);
  const roots = decode(Roots, read(m.dependencyRoots));
  for (const ref of roots.claims) {
    const record = decode(DependencyManifest, read(ref.record));
    read(ref.observations);
    assert.equal(claimRoot(record), ref.root);
    assert.equal(record.claim, ref.id);
  }
  return { roots, sources: proofs.sources ?? [] };
}
