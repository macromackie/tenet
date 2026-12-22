import { policySide } from "../evidence/equivalence.ts";
import type { PlanClaim } from "../../contracts/index.ts";
import type { Decision, Evidence } from "../evidence/evidence-records.ts";
import type { Batch, Claim } from "./checklist-document.ts";
import type { Tx, Work } from "./transaction.ts";

function shared(e: Evidence, b: Batch, c: Claim, policy: PlanClaim | undefined) {
  if (
    b.proposal !== null ||
    e.origin ||
    e.receipt ||
    e.conversation !== b.conversation ||
    e.task !== b.task
  )
    return false;
  if (!b.parts.some((part) => part.claim === e.claim)) return false;
  return compatible(e, c, policy);
}
function compatible(e: Evidence, c: Claim, policy: PlanClaim | undefined) {
  if (e.kind === "policy") return policy && policySide(policy, e);
  return ["file", "diff", "graph", "search"].includes(e.kind) && c.cell.endsWith("/" + e.side);
}

// Keep claim-local evidence for reuse and findings, pointing back to the original tool call.
export function bind(tx: Tx, b: Batch, c: Work, input: Decision): Decision {
  const policy = tx.rules.get(c.id);
  const refs = new Map<string, string>();
  for (const ref of input.refs) {
    const e = tx.doc.evidence.find((e) => e.id === ref);
    if (!e || e.claim === c.id || refs.has(ref) || !shared(e, b, c, policy)) continue;
    const id = "E" + (tx.doc.evidence.length + 1);
    tx.doc.evidence.push({
      ...e,
      id,
      claim: c.id,
      cell: c.cell,
      parent: e.parent ?? e.id,
      attempt: c.attempt,
    });
    c.evidence.push(id);
    refs.set(ref, id);
  }
  return { ...input, refs: input.refs.map((ref) => refs.get(ref) ?? ref) };
}

export function completeRanges(refs: readonly Evidence[]) {
  const whole = refs.filter((e) => !e.range && !e.truncated);
  const groups = Map.groupBy(
    refs.filter((e) => e.range),
    (e) => [e.side, e.kind, e.range?.key].join("/"),
  );
  for (const pages of groups.values()) {
    const sorted = pages.sort((a, b) => (a.range?.start ?? 0) - (b.range?.start ?? 0));
    let end = 0;
    for (const page of sorted) {
      if (!page.range || page.range.start > end) break;
      end = Math.max(end, page.range.end);
      if (end === page.range.total) {
        whole.push({ ...page, truncated: false });
        break;
      }
    }
  }
  return whole;
}
