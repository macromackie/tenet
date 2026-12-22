import { isDeepStrictEqual } from "node:util";
import { type Digest, fingerprint } from "../../snapshot/index.ts";
import type { CheckReport } from "./report-schemas.ts";
import type { ChecklistDoc, Claim } from "../checklist/checklist-document.ts";
import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Menu } from "../../tools/index.ts";
import { consistent, totals, exitCode, verification } from "./report-invariants.ts";
import type { Roots } from "./sealed-run.ts";
import { rowRoots } from "./dependencies.ts";
import { corroboration } from "../evidence/corroborate.ts";
import { exact, covered } from "../checklist/coverage.ts";
import { supportedPass } from "../checklist/decision-support.ts";

type RecordProof = {
  doc: ChecklistDoc;
  report: CheckReport;
  plan: ChecklistPlan;
  menu: Menu;
  roots: Roots;
};
export function verifyRecord(proof: RecordProof) {
  const { doc, report, plan, menu, roots } = proof;
  if (!consistent(plan, doc) || !samePlan(proof)) return false;
  if (
    !isDeepStrictEqual(
      [report.rows, report.claims, report.findings, report.spend, report.counts],
      [doc.rows, doc.claims, doc.findings, doc.activity.spend, totals(doc)],
    )
  )
    return false;
  if (menu.digest !== fingerprint(["menu/2", menu.targets, menu.consumers])) return false;
  if (
    !exact(
      roots.claims.map((x) => x.id),
      doc.claims.filter((c) => c.dependencies !== null).map((c) => c.id),
    ) ||
    !isDeepStrictEqual(roots.rows, rowRoots(plan, roots.claims))
  )
    return false;
  const receipts = new Map(doc.settledProbes.map((p) => [p.target, p.object]));
  if (
    receipts.size !== doc.settledProbes.length ||
    !exact([...receipts.values()], report.probes.receipts)
  )
    return false;
  const verified = { ...proof, receipts };
  return verifyTotals(verified) && verifyClaims(verified);
}
type VerifiedRecord = RecordProof & { receipts: Map<Digest, Digest> };
function verifyTotals({ report, menu, receipts }: VerifiedRecord) {
  const complete =
    !!report.rows.length &&
    report.end === "finished" &&
    !report.gaps.length &&
    report.rows.every((row) => row.complete);
  if (
    complete !== report.complete ||
    report.exit !==
      exitCode(
        report.end,
        report.findings.some((f) => f.blocking),
        complete,
      )
  )
    return false;
  const targets = menu.targets.filter((t) => t.required).map((t) => t.id);
  return (
    exact(targets, report.probes.targets) && (!complete || targets.every((id) => receipts.has(id)))
  );
}

function verifyClaims({ doc, plan, roots, menu, receipts }: VerifiedRecord) {
  if (!validFindings(doc)) return false;
  const claims = new Map(plan.claims.map((c) => [c.id, c]));
  if (doc.claims.some((c) => c.origin && !claims.has(c.origin.claim))) return false;
  const dependencies = new Map(roots.claims.map((c) => [c.id, c.root]));
  const evidence = Map.groupBy(doc.evidence, (e) => e.claim);
  const decisions = Map.groupBy(doc.decisions, (d) => d.part.claim);
  const required = new Map<Digest, Set<Digest>>();
  for (const u of menu.consumers)
    if (u.use !== "context") required.getOrInsertComputed(u.claim, () => new Set()).add(u.target);
  return doc.claims.every((c) => {
    const rule = claims.get(c.id);
    if (!rule) return false;
    if (c.dependencies !== (dependencies.get(c.id) ?? null)) return false;
    const refs = evidence.getOrInsert(c.id, []);
    if (
      !exact(
        c.evidence,
        refs.map((e) => e.id),
      )
    )
      return false;
    if (c.state === "unaffected") return rule.disposition === "unaffected";
    if (!exact(c.required, Array.from(required.get(c.id) ?? []))) return false;
    if (!c.complete) return true;
    const local = { ...doc, evidence: refs, decisions: decisions.getOrInsert(c.id, []) };
    return completeClaim(local, c, plan, rule, receipts);
  });
}
function completeClaim(
  doc: ChecklistDoc,
  c: Claim,
  plan: ChecklistPlan,
  rule: ChecklistPlan["claims"][number],
  receipts: Map<Digest, Digest>,
) {
  if (!covered(plan, c) || c.gaps.length || !c.evidence.length || rule.disposition !== "review")
    return false;
  if (!c.required.every((k) => receipts.has(k) && c.receipts.includes(receipts.get(k) ?? k)))
    return false;
  return proofKind(doc, c, plan, rule);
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
  const objects = new Set<string>(doc.settledProbes.map((p) => p.object));
  const decisions = new Map<string, ChecklistDoc["decisions"][number]>();
  for (const d of doc.decisions) decisions.getOrInsert(d.id, d);
  return doc.findings.every((f, index) => {
    if (f.id !== "F" + (index + 1) || !f.evidence.length || !f.confirmedBy.length) return false;
    if (f.confirmedBy.some((id) => objects.has(id))) return true;
    return doc.proposals.some(
      (v) =>
        v.status === "confirmed" &&
        v.challenge &&
        f.confirmedBy.includes(v.decision) &&
        f.confirmedBy.includes(v.challenge) &&
        independent(doc, v, decisions),
    );
  });
}
function independent(
  doc: ChecklistDoc,
  v: ChecklistDoc["proposals"][number],
  decisions: Map<string, ChecklistDoc["decisions"][number]>,
) {
  const proposal = decisions.get(v.decision);
  const answer = v.challenge ? decisions.get(v.challenge) : undefined;
  if (
    proposal?.outcome !== "proposeFailure" ||
    answer?.outcome !== "confirmed" ||
    answer.worker === proposal.worker ||
    answer.proposal !== v.id
  )
    return false;
  return !!corroboration({ proposal: v, prior: proposal, answer, evidence: doc.evidence });
}

function samePlan({ doc, report, plan }: RecordProof) {
  if (
    !report.verification ||
    !isDeepStrictEqual(
      report.verification,
      verification({ plan, doc, end: report.end, stale: report.stale }),
    )
  )
    return false;
  return report.run === doc.run && report.plan === plan.id && report.scope === plan.scope;
}
