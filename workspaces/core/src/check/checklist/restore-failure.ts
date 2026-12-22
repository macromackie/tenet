import type { Tx, Work } from "./transaction.ts";
import type { PriorFailure } from "./checklist-document.ts";

function names({ tx, prior }: { tx: Tx; prior: PriorFailure }) {
  const ids = new Map<string, string>();
  const { doc } = tx;
  for (const [i, e] of prior.evidence.entries()) ids.set(e.id, "E" + (doc.evidence.length + i + 1));
  for (const [i, d] of prior.decisions.entries())
    ids.set(d.id, "D" + (doc.decisions.length + i + 1));
  for (const [i, p] of prior.proposals.entries())
    ids.set(p.id, "V" + (doc.proposals.length + i + 1));
  return (id: string) => ids.get(id) ?? id;
}

export function preserve({ tx, c, prior }: { tx: Tx; c: Work; prior: PriorFailure }) {
  const { doc } = tx;
  if (c.state === "fail") return;
  const name = names({ tx, prior });
  const { origin, claim } = prior;
  for (const e of prior.evidence) {
    const id = name(e.id);
    doc.evidence.push({ ...e, id, origin });
    c.evidence.push(id);
  }
  for (const d of prior.decisions) {
    const id = name(d.id);
    doc.decisions.push({
      ...d,
      id,
      refs: d.refs.map(name),
      proposal: d.proposal && name(d.proposal),
    });
    c.decisions.push(id);
  }
  for (const p of prior.proposals)
    doc.proposals.push({
      ...p,
      id: name(p.id),
      primary: p.primary.map(name),
      decision: name(p.decision),
      challenge: p.challenge && name(p.challenge),
    });
  restoreFindings({ doc, c, name, prior });
  c.origin = origin;
  c.state = "fail";
  c.complete = claim.complete && !c.gaps.length;
  c.settled = true;
  c.covered = [...claim.covered];
  c.gaps.push(...claim.gaps);
}

function restoreFindings({
  doc,
  c,
  name,
  prior,
}: {
  doc: Tx["doc"];
  c: Work;
  name: (id: string) => string;
  prior: PriorFailure;
}) {
  for (const f of prior.findings) {
    const id = "F" + (doc.findings.length + 1);
    const comparison = f.comparison
      ? { ...f.comparison, refs: f.comparison.refs.map(name) }
      : undefined;
    doc.findings.push({
      ...f,
      id,
      evidence: f.evidence.map(name),
      confirmedBy: f.confirmedBy.map(name),
      ...(comparison ? { comparison } : {}),
    });
    c.findings.push(id);
  }
}
