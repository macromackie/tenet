import type { Digest } from "../../snapshot/index.ts";
import type { VerificationCompleteness } from "../evidence/evidence-records.ts";
import type { ChecklistPlan } from "../../contracts/index.ts";
import type { CheckReport, Counts } from "./report-schemas.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import { inventory } from "../checklist/coverage.ts";
import { outcome } from "../checklist/rollup.ts";

export type End = CheckReport["end"];
export function exitCode(end: End, fail: boolean, complete: boolean): CheckReport["exit"] {
  if (end === "cancelled") return 130;
  if (end === "failed") return 3;
  if (fail) return 1;
  return complete ? 0 : 2;
}
export function totals(doc: ChecklistDoc): Counts {
  const counts = {
    total: doc.rows.length,
    pass: 0,
    fail: 0,
    inconclusive: 0,
    unaffected: 0,
    unchanged: 0,
  };
  for (const row of doc.rows)
    if (row.state !== "running" && row.state !== "pending") counts[row.state]++;
  return counts;
}
export function consistent(plan: ChecklistPlan, doc: ChecklistDoc) {
  if (doc.phase !== "closed" || !inventory(plan, doc) || doc.claims.some((c) => !c.settled))
    return false;
  const index = new Map(doc.claims.map((c) => [c.id, c]));
  return doc.rows.every((r) => {
    const claims = r.claims.flatMap((id) => index.get(id) ?? []);
    return (
      r.settled &&
      r.state !== "pending" &&
      r.state !== "running" &&
      r.state === outcome(claims) &&
      r.complete === claims.every((c) => c.complete)
    );
  });
}
function verified({
  c,
  binding,
  receipts,
}: {
  c: ChecklistDoc["claims"][number] | undefined;
  binding: string;
  receipts: Map<Digest, Digest>;
}) {
  if (!c?.complete || !c.settled || c.gaps.length) return false;
  if (c.state === "unaffected") return true;
  if (binding === "semantic") return c.evidence.length > 0;
  return (
    c.required.length > 0 &&
    c.required.every((k) => {
      const digest = receipts.get(k);
      return digest && c.receipts.includes(digest);
    })
  );
}
export function verification({
  plan,
  doc,
  end,
  stale,
}: {
  plan: ChecklistPlan;
  doc: ChecklistDoc;
  end: End;
  stale: boolean;
}): VerificationCompleteness {
  const expected = plan.claims.map(({ id, binding }) => ({ id, binding: binding.kind }));
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  const receipts = new Map(doc.settledProbes.map((p) => [p.target, p.object]));
  const valid = !!expected.length && !stale && end === "finished" && !plan.gaps.length;
  const semantic = new Set(["provider", "turn_limit", "abandoned"]);
  let deterministicComplete =
    valid &&
    doc.gaps.every((g) => semantic.has(g.code)) &&
    doc.activity.targets.every((id) => receipts.has(id));
  let semanticComplete = valid && !doc.gaps.length;
  for (const { id, binding } of expected) {
    const c = claims.get(id);
    if (verified({ c, binding, receipts })) continue;
    if (binding === "semantic") semanticComplete = false;
    else deterministicComplete = false;
  }
  return { schema: "tenet.verification/1", expected, deterministicComplete, semanticComplete };
}
