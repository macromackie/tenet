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
  if (
    !refs.some((e) => e.kind === "file" || e.kind === "search") ||
    sourceIssue(plan, rule, rule.subjects, refs)
  )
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
  if (!rule) return "Unknown claim";
  const issue = judgment(tx.plan, rule, d, refs);
  if (issue) return issue;
  if (rule.scope === "equivalence")
    return occurrences(
      tx,
      d,
      refs.filter((e) => policySide(rule, e) && e.side === "head"),
    );
  const sources = refs.filter(
    (e) => e.kind !== "policy" && e.kind !== "probe" && behaviorSide(rule, e),
  );
  if (!sources.length) return "Missing behavior evidence";
  return occurrences(tx, d, sources);
}
function judgment(plan: ChecklistPlan, rule: PlanClaim, d: Decision, refs: readonly Evidence[]) {
  if (rule.scope === "equivalence") return policyProof(rule, d, refs);
  if (!d.reason.trim()) return "Explain the review judgment in reason";
  if (!policy(rule, refs)) return "Missing complete policy on " + rule.cell.split("/")[0];
  if (d.outcome !== "pass" && d.outcome !== "refuted") return;
  if (!d.counterexample?.trim()) return "Supply a concrete counterexample";
  return sourceIssue(plan, rule, d.part.subjects, refs);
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
const policyFile = /(^|\/)\.contracts\/|(^|\/)tenet\.toml$/u;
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
function sourceIssue(
  plan: ChecklistPlan,
  rule: PlanClaim,
  subjects: Digest,
  refs: readonly Evidence[],
) {
  const seen = seenPaths(rule, refs);
  if (rule.quantifier === "each") {
    const members = plan.sets.find((s) => s.id === subjects)?.members ?? [];
    const uncovered = members.filter((m) => !m.path || !seen.has(m.path));
    if (members.length && !uncovered.length) return;
    return sourceAdvice(
      rule,
      refs,
      uncovered.slice(0, 3).map((m) => m.path ?? m.id),
    );
  }

  const missing = new Set<string>();
  for (const path of sourcePaths(plan, rule, subjects)) {
    if (seen.has(path)) return;
    if (missing.size < 3) missing.add(path);
  }
  return sourceAdvice(rule, refs, [...missing]);
}

function* sourcePaths(plan: ChecklistPlan, rule: PlanClaim, subjects: Digest) {
  const paths = (id: Digest) => plan.paths.find((s) => s.id === id)?.paths ?? [];
  if (!semanticStandard(rule)) {
    const set = plan.sets.find((s) => s.id === subjects);
    for (const member of set?.members ?? []) if (member.path) yield member.path;
    yield* paths(rule.governed);
  }
  const policy = new Set(rule.policyPaths);
  for (const path of paths(rule.impact)) {
    if (!policy.has(path) && !policyFile.test(path)) yield path;
  }
}

function sourceAdvice(rule: PlanClaim, refs: readonly Evidence[], missing: string[]) {
  const side = rule.cell.split("/")[1];
  const reads = refs.filter((e) => e.kind === "file" || e.kind === "search");
  const details = [];
  if (missing.length) {
    const prefix = rule.quantifier === "each" ? "uncovered members " : "missing e.g. ";
    const removed = semanticStandard(rule)?.removed;
    const paths = missing.map((path) => (removed?.includes(path) ? "base " + path : path));
    details.push(prefix + paths.join(", "));
  }
  const wrong = reads.find((e) => !behaviorSide(rule, e));
  if (wrong) details.push(wrong.id + " is on the wrong side");
  const complete = new Set(completeRanges(reads).map((e) => e.range?.key));
  const partial = reads.find((e) => (e.range ? !complete.has(e.range.key) : e.truncated));
  if (partial) details.push(partial.id + " is truncated or missing pages");
  const request = "Cite a complete " + side + " source observation";
  return details.length ? request + " (" + details.join(", ") + ")" : request;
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
    ) && !judgment(plan, rule, decision, refs)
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
