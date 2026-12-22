import type { PlanClaim } from "../../contracts/index.ts";
import type { Decision, Evidence } from "./evidence-records.ts";

export function comparison(rule: PlanClaim) {
  if (rule.scope === "equivalence" && rule.binding.kind === "semantic")
    return rule.binding.equivalence;
  return undefined;
}

export function policySide(rule: PlanClaim, e: Evidence) {
  if (e.kind !== "policy" || !e.location) return false;
  const path = e.location.path;
  if (rule.scope !== "equivalence")
    return rule.cell.startsWith(e.side + "/") && rule.policyPaths.includes(path);
  return (
    comparison(rule)?.policies.some(
      (p) => p.path === path && p.side === e.side && p.source === e.source,
    ) ?? false
  );
}

// Require the whole frozen policy, including shared text and inherited obligations.
// A quoted defect anchor alone cannot stand in for its enclosing policy.
export function missingPolicies(rule: PlanClaim, refs: readonly Evidence[]) {
  const policies = comparison(rule)?.policies ?? [];
  return policies.filter((p) => {
    let end = 0;
    const spans = refs.filter(
      (e) =>
        e.kind === "policy" &&
        e.side === p.side &&
        e.location?.path === p.path &&
        e.source === p.source,
    );
    for (const e of spans.sort((a, b) => (a.range?.startByte ?? 0) - (b.range?.startByte ?? 0))) {
      if (e.excerpt === p.source && !e.truncated) return false;
      if (e.range && e.range.startByte <= end) end = Math.max(end, e.range.endByte);
    }
    return end !== p.bytes;
  });
}

export function policyProof(rule: PlanClaim, d: Decision, refs: readonly Evidence[]) {
  const target = comparison(rule);
  if (
    !target ||
    !target.policies.some((p) => p.side === "base") ||
    !target.policies.some((p) => p.side === "head")
  )
    return "Cite complete predecessor and successor policies on their bound sides";
  const missing = missingPolicies(rule, refs);
  if (missing.length) {
    const labels = missing.slice(0, 4).map((p) => p.side + " " + p.path);
    return "Cite complete predecessor and successor policies (missing " + labels.join(", ") + ")";
  }
  if (!d.reason.trim()) return "Explain the policy comparison";
  if (d.outcome === "pass" || d.outcome === "refuted") return preservation(d, target.authority);
  return;
}

function preservation(d: Decision, authority: string) {
  if (d.equivalence?.authority !== authority)
    return "Set equivalence.authority to " + JSON.stringify(authority);
  if (!d.equivalence.obligations.trim()) return "Supply equivalence.obligations";
  if (!d.counterexample?.trim()) return "Supply a concrete counterexample";
  return;
}
