import { policyProof, missingPolicies, policySide } from "../evidence/equivalence.ts";
import { completeRanges } from "./observations.ts";
import { semanticStandard, type ChecklistPlan, type PlanClaim } from "../../contracts/index.ts";
import { fingerprint, hashBytes, type Digest } from "../../snapshot/index.ts";
import type { ChecklistDoc, Claim } from "./checklist-document.ts";
import type { Decision, Evidence } from "../evidence/evidence-records.ts";
import type { Tx } from "./transaction.ts";
import { exact, members, receipts } from "./coverage.ts";

export function missingEvidence(plan: ChecklistPlan, rule: PlanClaim, refs: readonly Evidence[]) {
  if (rule.scope === "equivalence")
    return missingPolicies(rule, refs).map((p) => "policy " + p.side + " " + p.path);
  const missing = [];
  if (!policy(rule, refs)) missing.push("policy");
  if (!coveredSource(plan, rule, rule.subjects, seenPaths(rule, refs)))
    missing.push("governed file or search");
  return missing;
}
function receiptIssue(tx: Tx, c: Claim, supplied: readonly Digest[]) {
  if (!receipts(tx, c)) {
    const settled = new Map(tx.doc.settledProbes.map((p) => [p.target, p.object]));
    const required = c.required.map((target) => {
      const id = "P" + (tx.menu.targets.findIndex((t) => t.id === target) + 1);
      return id + " " + (settled.get(target) ?? "pending");
    });
    return (
      "Await required receipts " + required.join(", ") + ". Received " + JSON.stringify(supplied)
    );
  }
  if (exact(supplied, c.receipts)) return;
  const missing = new Set(c.receipts);
  const unexpected = supplied.filter((id) => !missing.delete(id));
  return [
    "Expected receipt digests " + JSON.stringify(c.receipts),
    "Missing " + JSON.stringify([...missing]),
    "Unexpected or duplicate " + JSON.stringify(unexpected),
    "Exclude contextual tools",
  ].join(". ");
}
export function support(tx: Tx, c: Claim, d: Decision, conversation: number) {
  const issue = receiptIssue(tx, c, d.receipts);
  if (issue) return issue;
  const refs = tx.doc.evidence.filter(
    (e) =>
      d.refs.includes(e.id) &&
      e.claim === c.id &&
      e.conversation === conversation &&
      !e.origin &&
      (e.attempt ?? c.attempt) === c.attempt,
  );
  const valid = refs.map((e) => e.id);
  if (!exact(d.refs, valid)) {
    const remaining = new Set(valid);
    const invalid = d.refs.filter((id) => !remaining.delete(id));
    return (
      "Missing or duplicate evidence " + invalid.join(", ") + " for this claim and conversation"
    );
  }
  return argument(tx, c, d, refs);
}
function argument(tx: Tx, c: Claim, d: Decision, refs: Evidence[]) {
  if (d.outcome === "inconclusive" || d.outcome === "disputed") return;
  const rule = tx.rules.get(c.id);
  if (rule?.scope === "equivalence") {
    const issue = policyProof(rule, d, refs);
    if (issue) return issue;
    return occurrences(
      tx,
      d,
      refs.filter((e) => policySide(rule, e) && e.side === "head"),
    );
  }
  if (!rule) return "Unknown claim";
  return behavior(tx, rule, d, refs);
}
function behavior(tx: Tx, rule: PlanClaim, d: Decision, refs: Evidence[]) {
  if (!d.reason.trim() || !policy(rule, refs)) return "Missing policy or argument";
  const sources = refs.filter(
    (e) => e.kind !== "policy" && e.kind !== "probe" && behaviorSide(rule, e),
  );
  if (d.outcome === "pass" || d.outcome === "refuted") {
    if (!positive(tx.plan, rule, d, refs))
      return "Cite a complete governed source observation and a counterexample";
  }
  if (!sources.length) return "Missing behavior evidence";
  return occurrences(tx, d, sources);
}
function behaviorSide(rule: PlanClaim, e: Evidence) {
  if (rule.cell.endsWith("/" + e.side)) return true;
  return (
    e.side === "base" && e.location && semanticStandard(rule)?.removed.includes(e.location.path)
  );
}
function adoption(e: Evidence) {
  return e.location?.path === "tenet.toml" && e.consultation && !e.parent;
}
function policy(rule: PlanClaim, refs: readonly Evidence[]) {
  return completeRanges(refs).some(
    (e) =>
      e.kind === "policy" &&
      (!semanticStandard(rule) || adoption(e)) &&
      !e.truncated &&
      e.location &&
      rule.policyPaths.includes(e.location.path) &&
      rule.cell.startsWith(e.side + "/"),
  );
}
function implementation(rule: PlanClaim, path: string) {
  return !rule.policyPaths.includes(path) && !/(^|\/)\.contracts\/|(^|\/)tenet\.toml$/u.test(path);
}
function seenPaths(rule: PlanClaim, refs: readonly Evidence[]) {
  const seen = new Set<string>();
  for (const e of completeRanges(refs)) {
    if (e.truncated || !behaviorSide(rule, e)) continue;
    if (e.kind === "file" && e.location) seen.add(e.location.path);
    if (e.kind === "search" && e.search?.term.trim())
      for (const path of e.search.matches) seen.add(path);
  }
  return seen;
}
function positive(plan: ChecklistPlan, rule: PlanClaim, d: Decision, refs: readonly Evidence[]) {
  if (rule.scope === "equivalence") return !policyProof(rule, d, refs);
  if (!d.reason.trim() || !d.counterexample?.trim() || !policy(rule, refs)) return false;
  return coveredSource(plan, rule, d.part.subjects, seenPaths(rule, refs));
}
function coveredSource(plan: ChecklistPlan, rule: PlanClaim, subjects: Digest, seen: Set<string>) {
  const observed = (path: string | null) =>
    path !== null && seen.has(path) && implementation(rule, path);
  const set = plan.sets.find((s) => s.id === subjects);
  if (semanticStandard(rule)) {
    const impacted = plan.paths.find((s) => s.id === rule.impact);
    return impacted?.paths.some(observed) ?? false;
  }
  if (rule.quantifier === "each")
    return (
      set !== undefined && set.members.length > 0 && set.members.every((m) => observed(m.path))
    );
  return (
    (set && set.members.some((m) => observed(m.path))) ||
    plan.paths.some(
      (s) => (s.id === rule.governed || s.id === rule.impact) && s.paths.some(observed),
    )
  );
}
function matchesCoveredPart(claim: Claim, subjects: Digest, decision: Decision) {
  return (
    decision.part.claim === claim.id &&
    decision.part.subjects === subjects &&
    claim.decisions.includes(decision.id) &&
    decision.outcome === "pass"
  );
}

function supportsDecision(
  doc: ChecklistDoc,
  plan: ChecklistPlan,
  rule: PlanClaim,
  decision: Decision,
) {
  const refs = doc.evidence.filter(
    (item) =>
      item.claim === decision.part.claim &&
      item.cell === rule.cell &&
      !item.origin &&
      decision.refs.includes(item.id),
  );
  return (
    exact(
      decision.refs,
      refs.map((item) => item.id),
    ) && positive(plan, rule, decision, refs)
  );
}

export function supportedPass(
  doc: ChecklistDoc,
  plan: ChecklistPlan,
  rule: PlanClaim,
  claim: Claim,
) {
  return claim.covered.every((subjects) =>
    doc.decisions.some(
      (decision) =>
        matchesCoveredPart(claim, subjects, decision) &&
        supportsDecision(doc, plan, rule, decision),
    ),
  );
}

function occurrences(tx: Tx, d: Decision, sources: Evidence[]) {
  for (const defect of d.defects) {
    if (!members(tx.plan, d.part.subjects).includes(defect.subject))
      return "Unassigned defect subject " + defect.subject;
    if (
      !defect.location ||
      !sources.some(
        (e) =>
          e.location &&
          fingerprint(e.location) === fingerprint(defect.location) &&
          e.excerpt === hashBytes(new TextEncoder().encode(defect.anchor)),
      )
    )
      return "Invalid citation range or anchor for " + defect.subject;
  }
  return;
}
