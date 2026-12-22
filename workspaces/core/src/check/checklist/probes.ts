import type { Tx } from "./transaction.ts";
import type { Evidence } from "../evidence/evidence-records.ts";
import type { ChecklistDoc } from "./checklist-document.ts";

export function pendingRequiredTargets(doc: ChecklistDoc) {
  const settled = new Set(doc.settledProbes.map((probe) => probe.target));
  return doc.activity.targets.filter((target) => !settled.has(target));
}

export function contextReceipt({ doc, menu }: Tx, { receipt, claim }: Evidence) {
  if (!receipt) return false;
  const targets = new Set(
    doc.settledProbes.filter((p) => p.object === receipt).map((p) => p.target),
  );
  return menu.consumers.some(
    (u) => u.claim === claim && u.use === "context" && targets.has(u.target),
  );
}
