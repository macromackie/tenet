import { isDeepStrictEqual } from "node:util";
import type { Claim, ChecklistRow, ChecklistDoc } from "./checklist-document.ts";
import type { State } from "../evidence/evidence-records.ts";
import { covered, live, receipts } from "./coverage.ts";
import type { Tx, Work } from "./transaction.ts";
import { gap } from "./initial-checklist.ts";

function settle(tx: Tx, c: Work) {
  if (c.state === "unaffected" || c.origin) return;
  const { doc } = tx;
  const active = doc.batches.some((b) => live(b) && b.parts.some((p) => p.claim === c.id));
  const open = doc.proposals.some((v) => v.claim === c.id && v.status === "open");
  const supported = covered(tx.plan, c) && receipts(tx, c) && !open;
  terminal(tx, c, supported, active, open);
}
function terminal(tx: Tx, c: Work, supported: boolean, active: boolean, open: boolean) {
  const { doc } = tx;
  if (doc.phase === "closed" && (!supported || active) && !c.gaps.length) {
    const stop = doc.gaps.find((g) => ["provider", "turn_limit", "abandoned"].includes(g.code));
    if (open) c.gaps.push(gap(c.id, "Unresolved challenge"));
    else if (stop) c.gaps.push({ ...stop, claim: c.id });
    else c.gaps.push(gap(c.id, "Outstanding work"));
  }
  c.complete = supported && !active && !c.gaps.length;
  finishState(tx, c, supported, active, open);
}
function finishState(tx: Tx, c: Work, supported: boolean, active: boolean, open: boolean) {
  const { doc } = tx;
  c.settled =
    doc.phase === "closed" ||
    (!active && !open && (supported || (!!c.gaps.length && receipts(tx, c))));
  if (c.state === "fail") return;
  if (c.gaps.length) c.state = "inconclusive";
  else if (c.complete) c.state = "pass";
}
export function outcome(claims: readonly Claim[]): State {
  if (claims.some((c) => c.state === "fail")) return "fail";
  if (claims.some((c) => c.gaps.length || c.state === "inconclusive")) return "inconclusive";
  if (claims.some((c) => !c.settled))
    return claims.every((c) => c.state === "pending") ? "pending" : "running";
  const applicable = claims.filter((c) => c.state !== "unaffected");
  if (!applicable.length) return "unaffected";
  return applicable.every((c) => c.state === "unchanged") ? "unchanged" : "pass";
}
function timing(r: ChecklistRow, claims: readonly Claim[], settled: boolean, atMs: number) {
  const executed = claims.some(
    (c) => !c.origin && c.state !== "unaffected" && c.state !== "pending",
  );
  if (!executed || (r.settled && settled)) return {};
  const startedMs = r.startedMs ?? atMs;
  if (!settled) return { startedMs, settledMs: null };
  const settledMs = Math.max(startedMs, atMs);
  // Reserve zero for rows that did no work, even when both commits share a clock tick.
  return { startedMs, settledMs, elapsedMs: Math.max(1, settledMs - startedMs) };
}

function row(tx: Tx, r: ChecklistRow): ChecklistRow {
  const claims = r.claims.flatMap((id) => tx.claims.get(id) ?? []);
  const state = outcome(claims);
  const origins = new Set(claims.filter((c) => c.state !== "unaffected").map((c) => c.origin?.run));
  const since = origins.size === 1 ? ([...origins][0] ?? null) : null;
  const settled = claims.every((c) => c.settled);
  return {
    ...r,
    ...timing(r, claims, settled, tx.op.atMs),
    state,
    settled,
    since,
    complete: claims.every((c) => c.complete),
    activity: settled ? null : state === "pending" ? null : "Checking",
    findings: [...new Set(claims.flatMap((c) => c.findings))],
    gaps: claims.flatMap((c) => c.gaps),
    why: [...new Map(claims.flatMap((c) => c.why).map((w) => [JSON.stringify(w), w])).values()],
  };
}
export function rollup(tx: Tx, before: ChecklistDoc) {
  const changed = new Set<string>();
  for (const [i, b] of tx.doc.batches.entries()) {
    if (!isDeepStrictEqual(b, before.batches[i])) for (const p of b.parts) changed.add(p.claim);
  }
  for (const [i, c] of tx.doc.claims.entries()) {
    settle(tx, c);
    const old = before.claims[i];
    if (changed.has(c.id) || !isDeepStrictEqual(old, c)) {
      c.version = (old?.version ?? 0) + 1;
      changed.add(c.id);
    }
  }
  const rows: string[] = [];
  tx.doc.rows = tx.doc.rows.map((r) => {
    const empty = !r.claims.length && !r.settled;
    if (!empty && !r.claims.some((id) => changed.has(id))) return r;
    rows.push(r.id);
    return { ...row(tx, r), version: r.version + 1 };
  });
  return rows;
}
