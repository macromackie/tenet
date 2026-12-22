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

function preservation(d: Decision, authority: string) {
  return (
    d.equivalence?.authority === authority &&
    d.equivalence.obligations.trim() &&
    d.counterexample?.trim()
  );
}

export function policyProof(rule: PlanClaim, d: Decision, refs: readonly Evidence[]) {
  const target = comparison(rule);
  if (
    !target ||
    !target.policies.some((p) => p.side === "base") ||
    !target.policies.some((p) => p.side === "head") ||
    missingPolicies(rule, refs).length
  )
    return "Cite complete predecessor and successor policies on their bound sides";
  if (!d.reason.trim()) return "Explain the policy comparison";
  if (d.outcome === "pass" || d.outcome === "refuted") {
    if (!preservation(d, target.authority))
      return "Supply equivalence.authority (base owner), equivalence.obligations and counterexample";
  }
  return;
}
