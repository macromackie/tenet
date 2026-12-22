import { strict as assert } from "node:assert";
import { Schema } from "effect";
import { type Digest, fingerprint } from "../../snapshot/index.ts";
import type { Menu } from "../../tools/index.ts";
import { Proofs, boundDigest, identity, frozenDigest } from "./identity.ts";
import {
  auditDigest,
  MaintenanceReceipt,
  compareMaintenance,
} from "../maintenance/maintenance-receipt.ts";
import { Verifier } from "../evidence/verifier.ts";
import { Packet } from "../maintenance/rubric-grounding.ts";
import { RubricTask, Judgment } from "../maintenance/assessment.ts";
import { judgeAudit, projectResult } from "../maintenance/judge-receipt.ts";
import { taskFor } from "../maintenance/rubric-plan.ts";
import { criteria } from "../maintenance/criteria.ts";
import { settle } from "../maintenance/score.ts";
import { RunManifest, records, Roots } from "./sealed-run.ts";
import { CheckReport } from "./report-schemas.ts";
import { DependencyManifest, claimRoot } from "./dependencies.ts";

type Read = (id: Digest) => Uint8Array;
type Decoder = <A>(schema: Schema.ConstraintDecoder<A>, raw: Uint8Array) => A;
type Archive = {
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
export function verifyRequest(archive: Archive) {
  const { read, decode, seal, report, menu } = archive;
  const proofs = decode(Proofs, read(seal.proofs));
  assert.deepEqual(proofs.policy, seal.policy);
  assert(
    proofs.base === seal.base &&
      proofs.head === seal.head &&
      proofs.seed === seal.seed &&
      proofs.trust === seal.trust,
  );
  const verifier = decode(Verifier, read(proofs.verifier));
  assert.equal(verifier.trust, seal.trust);
  const audit = verifyAudit({ archive, verifier: proofs.verifier });
  const inputs = frozenDigest({ record: report, menu, verifier, limits: proofs.limits, audit });
  const request = boundDigest({ inputs, binding: proofs.recheck });
  verifyReply({ proofs, report, inputs });
  assert.equal(request, seal.requestDigest);
  assert(
    [identity(request, true), identity(request, false)].includes(seal.identity),
    "Unbound request",
  );
  if (report.spend.requests) assert(seal.pi.length, "Missing trajectory");
  return proofs;
}

export function verifyInputs(archive: Archive) {
  const proofs = verifyRequest(archive);
  const { read, decode, seal, report } = archive;
  if (seal.packet) read(seal.packet);
  assert.equal(decode(records.policy, read(seal.policy.base)).digest, report.policy.base);
  assert.equal(decode(records.policy, read(seal.policy.head)).digest, report.policy.head);
  const roots = decode(Roots, read(seal.dependencyRoots));
  for (const ref of roots.claims) {
    const record = decode(DependencyManifest, read(ref.record));
    read(ref.observations);
    assert.equal(claimRoot(record), ref.root);
    assert.equal(record.claim, ref.id);
  }
  return { roots, sources: proofs.sources };
}
