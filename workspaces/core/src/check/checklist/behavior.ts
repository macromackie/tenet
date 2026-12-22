import { classification } from "./findings.ts";
import { policyProof } from "../evidence/equivalence.ts";
import { fingerprint } from "../../snapshot/index.ts";
import { gap } from "./initial-checklist.ts";
import type { Tx } from "./transaction.ts";
import type { Finding } from "./checklist-document.ts";
import type { PlanClaim } from "../../contracts/index.ts";

function cause({ doc, finding }: { doc: Tx["doc"]; finding: Finding }) {
  const decisions = doc.decisions.filter((d) => finding.confirmedBy.includes(d.id));
  const defects = decisions.flatMap((d) => d.defects.filter((x) => x.subject === finding.subject));
  if (decisions.length !== 2 || defects.length !== 2) return;
  return fingerprint(
    defects.map((d) => [
      d.subject,
      d.location?.path ?? null,
      d.code,
      d.anchor,
      d.observed,
      d.expected,
      d.consequence,
    ]),
  );
}

function weakening(tx: Tx, rule: PlanClaim, finding: Finding) {
  const decisions = tx.doc.decisions.filter((d) => finding.confirmedBy.includes(d.id));
  if (
    decisions.length !== 2 ||
    decisions.some((d) =>
      policyProof(
        rule,
        d,
        tx.doc.evidence.filter((e) => e.claim === rule.id && d.refs.includes(e.id)),
      ),
    )
  )
    return;
  return { basis: "worsened" as const, refs: finding.evidence };
}

function comparison(tx: Tx, rule: PlanClaim, finding: Finding, used: Set<string>) {
  if (rule.scope === "equivalence") return weakening(tx, rule, finding);
  return baseline({ tx, rule, finding, used });
}
function baseline({
  tx,
  rule,
  finding,
  used,
}: {
  tx: Tx;
  rule: PlanClaim;
  finding: Finding;
  used: Set<string>;
}) {
  const peer = tx.plan.claims.find(
    (p) =>
      p.cell === finding.comparison?.baseline &&
      p.clause === rule.clause &&
      p.requirement === rule.requirement &&
      p.scope === rule.scope &&
      p.binding.kind === "semantic",
  );
  const before = peer && tx.claims.get(peer.id);
  if (!before?.complete || !before.evidence.length) return;
  if (!before.findings.length) return { basis: "absent" as const, refs: before.evidence };
  const signature = cause({ doc: tx.doc, finding });
  if (!signature || before.subjects !== rule.subjects) return;
  const peers = tx.doc.findings.filter(
    (f) => before.findings.includes(f.id) && cause({ doc: tx.doc, finding: f }) === signature,
  );
  if (!peers.length) return;
  const match = peers.find((f) => !used.has(f.id));
  if (!match) return { basis: "worsened" as const, refs: before.evidence };
  used.add(match.id);
  return { basis: "equivalent" as const, refs: match.evidence };
}

// A second worker confirms the defect. Only a completed investigation under the
// same requirement can establish that its trigger and consequence were inherited.
export function reconcileBehavior(tx: Tx) {
  const {
    doc,
    op: { command },
  } = tx;
  if (command.kind !== "close") return;
  const fallback = command.emptyBase ? "absent" : "inconclusive";
  const used = new Set<string>();
  const audit = tx.plan.scope === "all";
  for (const [i, f] of doc.findings.entries()) {
    const semantic = judgment({ tx, f });
    if (!semantic) continue;
    const { c, rule } = semantic;
    const prior = comparison(tx, rule, f, used);
    const basis = prior ? prior.basis : fallback;
    if (!audit && basis === "inconclusive")
      c.gaps.push(gap(c.id, "Missing comparable evidence for " + c.clause, "comparison"));
    const refs = prior ? [...f.evidence, ...prior.refs] : f.evidence;
    doc.findings[i] = {
      ...f,
      ...classification({ cell: c.cell, basis, refs, audit, confirmed: true }),
    };
    if (!doc.findings.some((x) => x.claims.includes(c.id) && x.blocking)) c.state = "running";
  }
}

function judgment({ tx, f }: { tx: Tx; f: Finding }) {
  const [id] = f.claims;
  const rule = id && tx.rules.get(id);
  if (!rule || rule.binding.kind !== "semantic" || !rule.blocking) return;
  const c = tx.claims.get(rule.id);
  if (!c || c.origin) return;
  return { rule, c };
}
