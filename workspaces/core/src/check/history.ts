import { Schema as S } from "effect";
import { Digest } from "../snapshot/index.ts";
import { Path } from "../snapshot/index.ts";
import type { Effect } from "effect";
import type { CheckError } from "./errors.ts";
import { CheckReport, ChecklistDoc, Claim } from "./types.ts";
export const Lease = S.Struct({
  id: S.NonEmptyString,
  run: S.NonEmptyString,
  token: S.NonEmptyString,
  epoch: S.Natural,
  identity: Digest,
  previous: S.NullOr(S.NonEmptyString),
  directory: S.NonEmptyString,
  resumed: S.Boolean,
  startedMs: S.Natural,
  deadlineMs: S.Natural,
});
export type Lease = typeof Lease.Type;

export const EntryLink = S.Struct({
  conversation: S.Natural,
  entry: S.Natural,
  task: S.NullOr(S.Natural),
  call: S.NullOr(S.NonEmptyString),
  kind: S.NonEmptyString,
  worker: S.NonEmptyString,
  rows: S.Array(S.NonEmptyString),
  claims: S.Array(Digest),
  artifact: S.NullOr(Digest),
  observation: S.optionalKey(S.NonEmptyString),
  run: S.optionalKey(S.NonEmptyString),
  history: S.optionalKey(S.Struct({ run: S.NonEmptyString, manifest: Digest })),
  delivery: S.optionalKey(Digest),
  available: S.optionalKey(S.Array(Digest)),
  consultations: S.optionalKey(S.Array(Digest)),
  nested: S.optionalKey(
    S.Array(
      S.Struct({
        task: S.Natural,
        call: S.NonEmptyString,
        consultation: Digest,
      }),
    ),
  ),
});
export type EntryLink = typeof EntryLink.Type;
export const RunManifest = S.Struct({
  schema: S.Literal("tenet.run/2"),
  id: S.NonEmptyString,
  run: S.NonEmptyString,
  identity: Digest,
  requestDigest: Digest,
  previous: S.NullOr(S.NonEmptyString),
  replayedFrom: S.NullOr(S.NonEmptyString),
  packet: S.NullOr(Digest),
  started: S.Natural,
  deadline: S.Natural,
  trust: Digest,
  report: Digest,
  plan: Digest,
  base: Digest,
  head: Digest,
  seed: S.NullOr(Digest),
  policy: S.Struct({ base: Digest, head: Digest }),
  menu: Digest,
  document: Digest,
  dependencyRoots: Digest,
  proofs: Digest,
  objects: S.Array(Digest),
  origins: S.Array(S.NonEmptyString),
  entries: Digest,
  pi: S.Array(S.Struct({ path: Path, size: S.Natural, digest: Digest })),
});
export type RunManifest = typeof RunManifest.Type;

export const Publication = S.Struct({
  doc: ChecklistDoc,
  report: CheckReport,
  entries: S.Array(EntryLink),
  objects: S.Array(Digest),
  origins: S.Array(S.NonEmptyString),
  requestDigest: Digest,
  packet: S.NullOr(Digest),
  plan: Digest,
  menu: Digest,
  proofs: Digest,
  dependencyRoots: Digest,
});
export type Publication = typeof Publication.Type;

export const PriorClaim = S.Struct({
  run: S.NonEmptyString,
  claim: Claim,
  proof: Digest,
  manifest: Digest,
});
export type PriorClaim = typeof PriorClaim.Type;

export type Archive = {
  legacy?: import("./archived.ts").OldMaintenance;
  report: CheckReport;
  manifest: Digest;
  seal: RunManifest;
  pi: string | null;
  missing: readonly string[];
  get(digest: Digest): Effect.Effect<Uint8Array, CheckError>;
  links: readonly EntryLink[];
  origins: readonly string[];
};
import { ArchivedPlan, type ChecklistPlan, Policy } from "../contracts/index.ts";
import { Menu, ProbeReceipt } from "../tools/index.ts";
import { fingerprint } from "../snapshot/index.ts";
import { consistent, totals, exitCode, verification } from "./report.ts";
import { Roots, rowRoots } from "./dependencies.ts";
import { locus, matchesProposal, occurrence } from "./findings.ts";
import { exact, covered, supportedPass } from "./coverage.ts";
export const records = { plan: ArchivedPlan, policy: Policy, menu: Menu, receipt: ProbeReceipt };
export function verifyRecord(
  doc: ChecklistDoc,
  r: CheckReport,
  plan: ChecklistPlan,
  menu: Menu,
  roots: Roots,
) {
  if (!consistent(plan, doc) || !samePlan(doc, r, plan)) return false;
  if (
    fingerprint([r.rows, r.claims, r.findings, r.spend, r.counts]) !==
    fingerprint([doc.rows, doc.claims, doc.findings, doc.activity.spend, totals(doc)])
  )
    return false;
  if (menu.digest !== fingerprint(["menu/2", menu.targets, menu.consumers])) return false;
  if (
    !exact(
      roots.claims.map((x) => x.id),
      doc.claims.filter((c) => c.dependencies !== null).map((c) => c.id),
    ) ||
    fingerprint(roots.rows) !== fingerprint(rowRoots(plan, roots.claims))
  )
    return false;
  return (
    verifiedIds(doc, r, plan, menu) &&
    verifyTotals(doc, r, menu) &&
    verifyClaims(doc, r, plan, roots)
  );
}
function verifyTotals(doc: ChecklistDoc, r: CheckReport, menu: Menu) {
  const complete =
    !!r.rows.length &&
    r.end === "finished" &&
    !r.gaps.length &&
    r.rows.every((row) => row.complete);
  if (
    complete !== r.complete ||
    r.exit !==
      exitCode(
        r.end,
        r.findings.some((f) => f.blocking),
        complete,
      )
  )
    return false;
  const targets = menu.targets.filter((t) => t.required).map((t) => t.id);
  if (
    !exact(targets, r.probes.targets) ||
    (complete && targets.some((id) => !doc.settledProbes.some((p) => p.target === id)))
  )
    return false;
  return true;
}
function verifyClaims(doc: ChecklistDoc, r: CheckReport, plan: ChecklistPlan, roots: Roots) {
  const dependencies = new Map(roots.claims.map((c) => [c.id, c.root]));
  for (const c of doc.claims) {
    if (c.complete && c.state !== "unaffected" && !covered(plan, c)) return false;
    if (
      !exact(
        c.evidence,
        doc.evidence.filter((e) => e.claim === c.id).map((e) => e.id),
      )
    )
      return false;
    const origin = c.origin;
    if (origin && !r.claims.some((x) => x.id === origin.claim)) return false;
    if (c.dependencies !== (dependencies.get(c.id) ?? null)) return false;
  }
  return true;
}

function verifiedIds(doc: ChecklistDoc, r: CheckReport, plan: ChecklistPlan, menu: Menu) {
  const claims = new Map(plan.claims.map((c) => [c.id, c]));
  const receipts = new Map(doc.settledProbes.map((p) => [p.target, p.object]));
  if (
    receipts.size !== doc.settledProbes.length ||
    !exact([...receipts.values()], r.probes.receipts)
  )
    return false;
  if (!validFindings(doc)) return false;
  return doc.claims.every((c) => {
    const rule = claims.get(c.id);
    if (!rule) return false;
    if (c.state === "unaffected") return rule.disposition === "unaffected";
    const required = menu.consumers
      .filter((u) => u.claim === c.id && u.use !== "context")
      .map((u) => u.target);
    if (!exact(c.required, [...new Set(required)])) return false;
    if (!c.complete) return true;
    if (c.gaps.length || !c.evidence.length || rule.disposition !== "review") return false;
    if (!c.required.every((k) => receipts.has(k) && c.receipts.includes(receipts.get(k) ?? k)))
      return false;
    return proofKind(doc, c, plan, rule);
  });
}
function proofKind(
  doc: ChecklistDoc,
  c: Claim,
  plan: ChecklistPlan,
  rule: ChecklistPlan["claims"][number],
) {
  if (c.state === "fail")
    return doc.findings.some(
      (f) => f.blocking && f.claims.includes(c.id) && c.findings.includes(f.id),
    );
  if (c.origin) return c.state === "unchanged";
  if (c.findings.length)
    return doc.findings.some((f) => f.claims.includes(c.id) && c.findings.includes(f.id));
  if (rule.binding.kind !== "semantic") return c.receipts.length > 0;
  return supportedPass(doc, plan, rule, c);
}
function validFindings(doc: ChecklistDoc) {
  return doc.findings.every((f, index) => {
    if (f.id !== "F" + (index + 1) || !f.evidence.length || !f.confirmedBy.length) return false;
    if (doc.settledProbes.some((p) => f.confirmedBy.includes(p.object))) return true;
    return doc.proposals.some(
      (v) =>
        v.status === "confirmed" &&
        v.challenge &&
        f.confirmedBy.includes(v.decision) &&
        f.confirmedBy.includes(v.challenge) &&
        independent(doc, v),
    );
  });
}
function independent(doc: ChecklistDoc, v: ChecklistDoc["proposals"][number]) {
  const proposal = doc.decisions.find((d) => d.id === v.decision);
  const answer = doc.decisions.find((d) => d.id === v.challenge);
  if (
    proposal?.outcome !== "proposeFailure" ||
    answer?.outcome !== "confirmed" ||
    answer.worker === proposal.worker ||
    answer.proposal !== v.id
  )
    return false;
  // Historical seals did not record a causal code on the proposal.
  if (!v.locus?.code) return true;
  const recorded = fingerprint(v.locus);
  const original = proposal.defects.some(
    (d) => occurrence(d) === v.occurrence && fingerprint(locus(d)) === recorded,
  );
  if (!original) return false;
  return answer.defects.some((d) => matchesProposal(v, answer.part.claim, d));
}

function samePlan(doc: ChecklistDoc, r: CheckReport, plan: ChecklistPlan) {
  if (
    r.verification &&
    fingerprint(r.verification) !==
      fingerprint(verification({ plan, doc, end: r.end, stale: r.stale }))
  )
    return false;
  return r.run === doc.run && r.plan === plan.id && r.scope === plan.scope;
}
