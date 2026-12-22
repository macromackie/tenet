import type { ChecklistPlan, PlanClaim } from "../../contracts/index.ts";
import type { Menu } from "../../tools/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import type { ChecklistDoc, Claim } from "./checklist-document.ts";
import type { Gap, Spend, Part } from "../evidence/evidence-records.ts";

export const emptySpend: Spend = {
  requests: 0,
  retries: 0,
  compactions: 0,
  tokens: 0,
  usd: 0,
  uncertainUsd: 0,
  uncertainTokens: 0,
};
export function gap(claim: Digest | null, reason: string, code = "incomplete"): Gap {
  return { claim, code, reason, retry: "Resolve the gap and run tenet check again." };
}
export function part({ id, subjects, version, attempt }: Claim): Part {
  return { claim: id, subjects, version, attempt };
}
function pending(c: PlanClaim, targets: readonly Digest[]): Claim {
  const { id, row, clause, cell, subjects } = c;
  return {
    id,
    row,
    clause,
    cell,
    subjects,
    version: 0,
    attempt: 0,
    state: "pending",
    complete: false,
    settled: false,
    required: [...new Set(targets)].sort(),
    receipts: [],
    covered: [],
    decisions: [],
    evidence: [],
    findings: [],
    gaps: [],
    origin: null,
    dependencies: null,
    why: [],
  };
}
function inventoryRows(plan: ChecklistPlan) {
  const rows: ChecklistDoc["rows"] = plan.rows.map((r) => ({
    ...r,
    version: 0,
    state: "pending",
    activity: null,
    complete: false,
    settled: false,
    since: null,
    why: [],
    findings: [],
    gaps: [],
    elapsedMs: 0,
  }));
  return rows;
}
export function initial(
  run: string,
  identity: Digest,
  plan: ChecklistPlan,
  menu: Menu,
): ChecklistDoc {
  const required = new Map<Digest, Digest[]>();
  for (const item of menu.consumers)
    if (item.use !== "context")
      required.getOrInsertComputed(item.claim, () => []).push(item.target);
  const gaps = plan.gaps.map((reason) => gap(null, reason, "plan"));
  if (!plan.rows.length) gaps.push(gap(null, "Empty checklist", "inventory"));
  const targets = menu.targets.filter((t) => t.required).map((t) => t.id);
  const rows = inventoryRows(plan);
  const claims = plan.claims.map((c, i) => ({
    ...pending(c, required.get(c.id) ?? []),
    handle: "C" + (i + 1),
  }));
  return {
    schema: "tenet.checklist/2",
    run,
    identity,
    plan: plan.id,
    version: 0,
    phase: "open",
    rows,
    claims,
    batches: [],
    proposals: [],
    decisions: [],
    evidence: [],
    findings: [],
    operations: [],
    settledProbes: [],
    gaps,
    activity: {
      scope: plan.scope,
      comparison: "HEAD",
      targets,
      spend: emptySpend,
      maxUsd: 0,
      maxTokens: 0,
      deadlineMs: 0,
    },
  };
}
