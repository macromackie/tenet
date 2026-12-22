import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Menu } from "../../tools/index.ts";
import type { ChecklistDoc, Claim } from "./checklist-document.ts";
import type { Op } from "./commands.ts";

// Inferred draft types keep shared arrays readonly. Copy only lists that reducer steps mutate.
export type Work = ReturnType<typeof work>;
export type Tx = ReturnType<typeof draft>;
function work(c: Claim) {
  return {
    ...c,
    covered: [...c.covered],
    receipts: [...c.receipts],
    decisions: [...c.decisions],
    evidence: [...c.evidence],
    findings: [...c.findings],
    gaps: [...c.gaps],
  };
}
export function byId<T extends { id: string }>(items: readonly T[]) {
  const index = new Map<T["id"], T>();
  for (const item of items) index.set(item.id, item);
  return index;
}
export function draft(plan: ChecklistPlan, menu: Menu, d: ChecklistDoc, op: Op) {
  const doc = {
    ...d,
    claims: d.claims.map(work),
    batches: d.batches.map((b) => ({ ...b, reports: [...b.reports] })),
    proposals: d.proposals.map((p) => ({ ...p })),
    decisions: [...d.decisions],
    evidence: [...d.evidence],
    settledProbes: [...d.settledProbes],
    findings: [...d.findings],
  };
  const ids: string[] = [];
  return { doc, op, plan, menu, ids, claims: byId(doc.claims), rules: byId(plan.claims) };
}
