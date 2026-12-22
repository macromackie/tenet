import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import type { ChecklistDoc, Claim, Batch } from "./checklist-document.ts";
import type { Part } from "../evidence/evidence-records.ts";
import { type Tx, byId } from "./transaction.ts";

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
  const rows = byId(plan.rows);
  const claims = byId(plan.claims);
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
export function members(plan: ChecklistPlan, id: Digest) {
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
  if (!c.required.length) return !c.receipts.length;
  const objects = new Map(tx.doc.settledProbes.map((p) => [p.target, p.object]));
  return (
    c.required.every((k) => objects.has(k)) &&
    exact(
      c.receipts,
      c.required.flatMap((k) => objects.get(k) ?? []),
    )
  );
}
