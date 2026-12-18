import { strict as assert } from "node:assert";
import { Schema } from "effect";
import { type Digest, fingerprint } from "../snapshot/index.ts";
import type { Menu } from "../tools/index.ts";
import { Proofs, boundDigest, auditDigest, Verifier, identity, frozenDigest } from "./identity.ts";
import { MaintenanceReceipt, compareMaintenance } from "./maintenance.ts";
import { Packet } from "./rubric-evidence.ts";
import { RubricTask, Judgment } from "./assessment.ts";
import { judgeAudit, projectResult } from "./rubric-audit.ts";
import { taskFor } from "./rubric-plan.ts";
import { criteria } from "./rubric.ts";
import { StoredVerifier, historicalAudit, type OldMaintenance } from "./archived.ts";
import { settle } from "./score.ts";
import { RunManifest, records } from "./history.ts";
import { CheckReport } from "./types.ts";
import { DependencyManifest, Roots, claimRoot } from "./dependencies.ts";

type Read = (id: Digest) => Uint8Array;
type Decoder = <A>(schema: Schema.ConstraintDecoder<A>, raw: Uint8Array) => A;
type Archive = {
  legacy?: OldMaintenance;
  read: Read;
  decode: Decoder;
  report: CheckReport;
  seal: RunManifest;
  menu: Menu;
};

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
type Results = { archive: Archive; receipt: MaintenanceReceipt; samples: Digest };
function verifyResults({ archive: { read, decode }, receipt, samples }: Results) {
  const selection = decode(Samples, read(samples));
  const verifier = decode(Verifier, read(receipt.verifier));
  for (const { criterion, subject, audit, judgment, value, reason } of receipt.results) {
    const packet = decode(Packet, read(audit.packet));
    const task = taskFor(packet);
    assert.equal(task.id, audit.packet);
    assert.equal(packet.snapshot, receipt.snapshot);
    assert.equal(packet.rubric, receipt.rubric);
    assert.equal(packet.criterion, criterion);
    assert.equal(packet.subject, subject);
    assert.equal(audit.rubric, receipt.rubric);
    assert.equal(audit.sampler, receipt.sampler);
    const sample = selection.find((s) => s.criterion === criterion);
    assert(sample && sample.subject === subject);
    assert.deepEqual(audit.selection, {
      rank: sample.rank || null,
      matchedControl: sample.matchedControl,
    });
    const { judge } = audit;
    let result: Judgment;
    if (judgment) {
      result = decode(Judgment, read(judgment));
      assert("answer" in result && result.task === task.id);
      assert(!result.rejection || result.answer.kind === "gap");
      assert(Packet.supports(packet, result.answer));
    } else {
      assert(!("value" in judge));
      result = {
        task: task.id,
        reason: judge.reason,
        ...(judge.spend ? { spend: judge.spend } : {}),
      };
    }
    assert.deepEqual(
      judge,
      judgeAudit({ task, verifier, packet, result, fallback: "no-provider" }),
    );
    const outcome = settle("answer" in result ? result.answer : undefined);
    assert.equal(value, outcome.value);
    assert.equal(reason, value === 0 ? criteria[criterion].action : outcome.reason);
  }
}

function verifyAudit({ archive, verifier }: { archive: Archive; verifier: Digest }) {
  const { read, decode, report } = archive;
  assert(!archive.legacy);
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

function verifyReply({
  proofs,
  report,
  inputs,
}: {
  proofs: Proofs;
  report: CheckReport;
  inputs: Digest;
}) {
  assert.equal(proofs.recheck?.target, report.recheck?.target);
  if (proofs.recheck) assert.equal(proofs.recheck.inputs, inputs);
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
  const verifier = decode(StoredVerifier, read(proofs.verifier));
  assert.equal(verifier.trust, m.trust);
  const audit =
    "worker" in verifier
      ? verifyAudit({ archive, verifier: proofs.verifier })
      : historicalAudit(archive, proofs.verifier);
  const inputs = frozenDigest(r, menu, verifier, proofs.limits, audit);
  const request = boundDigest({ inputs, binding: proofs.recheck });
  verifyReply({ proofs, report: r, inputs });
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
  return { roots, sources: proofs.sources ?? [], historical: !("worker" in verifier) };
}
