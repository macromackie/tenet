import { policyProof, missingPolicies, policySide } from "./equivalence.ts";
import { completeRanges } from "./observations.ts";
import { semanticStandard, type ChecklistPlan, type PlanClaim } from "../contracts/index.ts";
import type { Menu } from "../tools/index.ts";
import { fingerprint, hashBytes, type Digest } from "../snapshot/index.ts";
import type { ChecklistDoc, Claim, Batch } from "./types.ts";
import type { Part, Decision, Evidence, Proposal } from "./evidence.ts";
import type { Op } from "./commands.ts";
type Mutable<T> = {
  -readonly [P in keyof T]: T[P] extends readonly (infer V)[] ? V[] : T[P];
};
export type Work = Mutable<Claim>;
type Draft = Omit<Mutable<ChecklistDoc>, "claims" | "batches" | "proposals"> & {
  claims: Work[];
  batches: Mutable<Batch>[];
  proposals: Mutable<Proposal>[];
};
export type Tx = {
  doc: Draft;
  op: Op;
  plan: ChecklistPlan;
  menu: Menu;
  ids: string[];
  claims: Map<Digest, Work>;
  rules: Map<Digest, PlanClaim>;
};
function work(c: Claim): Work {
  return {
    ...c,
    required: [...c.required],
    covered: [...c.covered],
    receipts: [...c.receipts],
    decisions: [...c.decisions],
    evidence: [...c.evidence],
    findings: [...c.findings],
    gaps: [...c.gaps],
    why: [...c.why],
  };
}
export function draft(plan: ChecklistPlan, menu: Menu, d: ChecklistDoc, op: Op): Tx {
  const claims = d.claims.map(work);
  const doc: Draft = {
    ...d,
    claims,
    rows: [...d.rows],
    operations: [...d.operations],
    batches: d.batches.map((b) => ({ ...b, parts: [...b.parts], reports: [...b.reports] })),
    proposals: d.proposals.map((p) => ({ ...p, primary: [...p.primary] })),
    gaps: [...d.gaps],
    decisions: [...d.decisions],
    evidence: [...d.evidence],
    settledProbes: [...d.settledProbes],
    findings: [...d.findings],
  };
  return {
    doc,
    op,
    plan,
    menu,
    ids: [],
    claims: new Map(claims.map((c) => [c.id, c])),
    rules: new Map(plan.claims.map((r) => [r.id, r])),
  };
}
export function exact<T>(actual: readonly T[], expected: readonly T[]) {
  const set = new Set(actual);
  return (
    actual.length === expected.length &&
    actual.length === set.size &&
    new Set(expected).size === expected.length &&
    expected.every((id) => set.has(id))
  );
}
export function inventory(plan: ChecklistPlan, d: ChecklistDoc) {
  if (
    d.plan !== plan.id ||
    !exact(
      d.rows.map((r) => r.id),
      plan.rows.map((r) => r.id),
    ) ||
    !exact(
      d.claims.map((c) => c.id),
      plan.claims.map((c) => c.id),
    )
  )
    return false;
  const rows = new Map(plan.rows.map((r) => [r.id, r]));
  const claims = new Map(plan.claims.map((c) => [c.id, c]));
  return (
    d.rows.every((r) => exact(r.claims, rows.get(r.id)?.claims ?? [])) &&
    d.claims.every((c) => {
      const r = claims.get(c.id);
      return (
        r &&
        r.row === c.row &&
        r.cell === c.cell &&
        r.subjects === c.subjects &&
        r.clause === c.clause
      );
    })
  );
}
function members(plan: ChecklistPlan, id: Digest) {
  return plan.sets.find((s) => s.id === id)?.members.map((m) => m.id) ?? [];
}
export function covered(plan: ChecklistPlan, c: Claim) {
  if (c.covered.length === 1 && c.covered[0] === c.subjects) return true;
  const all = members(plan, c.subjects);
  return (
    all.length > 0 &&
    exact(
      c.covered.flatMap((id) => members(plan, id)),
      all,
    )
  );
}
export function available(tx: Tx, c: Claim, p: Part, others: readonly Part[] = []) {
  if (c.settled || c.state === "pending" || p.version !== c.version || p.attempt !== c.attempt)
    return false;
  const used = [...c.covered, ...others.filter((o) => o.claim === p.claim).map((o) => o.subjects)];
  if (p.subjects === c.subjects) return !used.length;
  if (tx.rules.get(c.id)?.quantifier !== "each") return false;
  const all = new Set(members(tx.plan, c.subjects)),
    subset = members(tx.plan, p.subjects);
  const taken = new Set(used.flatMap((id) => members(tx.plan, id)));
  return subset.length > 0 && subset.every((id) => all.has(id) && !taken.has(id));
}
export function live(b: Batch) {
  return b.status === "assigned" || b.status === "reported";
}
export function pending(doc: ChecklistDoc) {
  const ids = new Set(doc.claims.filter((c) => !c.settled).map((c) => c.id));
  for (const b of doc.batches) if (live(b)) for (const p of b.parts) ids.add(p.claim);
  for (const v of doc.proposals) if (v.status === "open") ids.add(v.claim);
  return [...ids].sort();
}
export function receipts(tx: Tx, c: Claim) {
  const objects = new Map(tx.doc.settledProbes.map((p) => [p.target, p.object]));
  return (
    c.required.every((k) => objects.has(k)) &&
    exact(
      c.receipts,
      c.required.flatMap((k) => objects.get(k) ?? []),
    )
  );
}
export function missingEvidence(plan: ChecklistPlan, rule: PlanClaim, refs: readonly Evidence[]) {
  if (rule.scope === "equivalence")
    return missingPolicies(rule, refs).map((p) => "policy " + p.side + " " + p.path);
  const missing = [];
  if (!policy(rule, refs)) missing.push("policy");
  if (!coveredSource(plan, rule, rule.subjects, seenPaths(rule, refs)))
    missing.push("governed file or search");
  return missing;
}
export function support(tx: Tx, c: Claim, d: Decision, conversation: number) {
  const refs = tx.doc.evidence.filter(
    (e) =>
      d.refs.includes(e.id) &&
      e.claim === c.id &&
      e.conversation === conversation &&
      !e.origin &&
      (e.attempt ?? c.attempt) === c.attempt,
  );
  if (
    !exact(
      d.refs,
      refs.map((e) => e.id),
    ) ||
    !exact(d.receipts, c.receipts) ||
    !receipts(tx, c)
  )
    return "Use only this claim’s current conversation E refs and exact required receipt digests";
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
export function supportedPass(doc: ChecklistDoc, plan: ChecklistPlan, rule: PlanClaim, c: Claim) {
  return c.covered.every((set) =>
    doc.decisions.some((d) => {
      if (
        d.part.claim !== c.id ||
        d.part.subjects !== set ||
        !c.decisions.includes(d.id) ||
        d.outcome !== "pass"
      )
        return false;
      const refs = doc.evidence.filter(
        (e) => e.claim === c.id && e.cell === rule.cell && !e.origin && d.refs.includes(e.id),
      );
      return (
        exact(
          d.refs,
          refs.map((e) => e.id),
        ) && positive(plan, rule, d, refs)
      );
    }),
  );
}
function occurrences(tx: Tx, d: Decision, sources: Evidence[]) {
  for (const defect of d.defects) {
    if (
      !members(tx.plan, d.part.subjects).includes(defect.subject) ||
      !defect.location ||
      !sources.some(
        (e) =>
          e.location &&
          fingerprint(e.location) === fingerprint(defect.location) &&
          e.excerpt === hashBytes(new TextEncoder().encode(defect.anchor)),
      )
    )
      return "Unverified occurrence";
  }
  return;
}
