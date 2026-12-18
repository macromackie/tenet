import { Schema as S } from "effect";
import type { Location } from "../tools/index.ts";
import { Claim, Finding, type ChecklistDoc } from "./types.ts";
import { Decision, Evidence, Origin, Proposal } from "./evidence.ts";
import type { RecheckRequest } from "./recheck.ts";
import { reason } from "./invalidation.ts";
import type { Run } from "./dispatch.ts";
import type { Startup } from "./commands.ts";
import type { Tx, Work } from "./coverage.ts";

export const PriorFailure = S.Struct({
  claim: Claim,
  origin: Origin,
  findings: S.Array(Finding),
  decisions: S.Array(Decision),
  proposals: S.Array(Proposal),
  evidence: S.Array(Evidence),
});
type PriorFailure = typeof PriorFailure.Type;

export function priorFailure({
  request,
  claim,
}: {
  request: Pick<RecheckRequest, "archive" | "doc">;
  claim: Claim;
}): PriorFailure {
  const { doc, archive } = request;
  const origin = claim.origin ?? {
    claim: claim.id,
    run: doc.run,
    manifest: archive.manifest,
    evidence: claim.evidence,
  };
  const findings = doc.findings.filter((f) => claim.findings.includes(f.id));
  const confirmed = new Set(findings.flatMap((f) => f.confirmedBy));
  return {
    claim,
    origin,
    findings,
    decisions: doc.decisions.filter((d) => confirmed.has(d.id)),
    proposals: doc.proposals.filter((p) => confirmed.has(p.decision)),
    evidence: doc.evidence.filter((e) => e.claim === claim.id),
  };
}

function covers({ outer, inner }: { outer: Location | null; inner: Location | null }) {
  if (!outer || !inner || outer.path !== inner.path) return false;
  return (
    (outer.line < inner.line || (outer.line === inner.line && outer.column <= inner.column)) &&
    (outer.endLine > inner.endLine ||
      (outer.endLine === inner.endLine && outer.endColumn >= inner.endColumn))
  );
}
function reversal({ doc, prior }: { doc: ChecklistDoc; prior: PriorFailure }) {
  const c = doc.claims.find((x) => x.id === prior.claim.id);
  if (!c?.complete || c.state !== "pass" || c.findings.length) return false;
  const observations = doc.decisions.filter((d) => d.part.claim === c.id && d.worker !== "root");
  if (!observations.length || observations.some((d) => d.outcome !== "pass")) return false;
  const accepted = observations.filter((d) => c.decisions.includes(d.id));
  if (accepted.length !== c.covered.length) return false;
  const cited = new Set(accepted.flatMap((d) => d.refs));
  const refs = doc.evidence.filter(
    (e) =>
      cited.has(e.id) &&
      !e.origin &&
      e.location &&
      (e.kind === "file" || e.kind === "search") &&
      e.cell.endsWith("/" + e.side),
  );
  const checked = prior.findings.every((f) =>
    refs.some((e) => covers({ outer: e.location, inner: f.location })),
  );
  return (
    checked &&
    refs.some(
      (e) =>
        !prior.evidence.some(
          (old) => old.side === e.side && covers({ outer: old.location, inner: e.location }),
        ),
    )
  );
}
export function retainFailures({ request, doc }: { request: RecheckRequest; doc: ChecklistDoc }) {
  if (request.inputsChanged || request.escalation) return [];
  const failures = [];
  const reference = request.previousState === "fail" ? request : (request.recent ?? request);
  for (const claim of reference.doc.claims) {
    if (claim.state !== "fail" || !request.claims.includes(claim.id)) continue;
    if (!reference.doc.proposals.some((p) => p.claim === claim.id && p.status === "confirmed"))
      continue;
    const prior = priorFailure({ request: reference, claim });
    if (!reversal({ doc, prior })) failures.push(prior);
  }
  return failures;
}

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

export function targeted({
  r,
  claim,
}: {
  r: Run;
  claim: Run["plan"]["claims"][number];
}): Startup | undefined {
  const request = r.recheck;
  if (!request) return;
  if (request.claims.includes(claim.id))
    return {
      kind: "invalidate",
      claim: claim.id,
      why: [reason("Caller requested a recheck of " + request.target)],
    };
  if (request.inputsChanged) return;
  return retained({ request, claim, plan: r.plan.id });
}
function retained({
  request,
  claim,
  plan,
}: {
  request: RecheckRequest;
  claim: Run["plan"]["claims"][number];
  plan: Run["plan"]["id"];
}): Startup | undefined {
  const reference = request.recent ?? request;
  if (reference.archive.report.stale || reference.archive.report.plan !== plan) return;
  const c = reference.doc.claims.find((x) => x.id === claim.id);
  if (!c || c.required.length) return;
  const entry = {
    kind: "invalidate" as const,
    claim: c.id,
    why: [reason("Unchanged since " + reference.doc.run)],
  };
  if (c.state === "inconclusive") return { ...entry, gaps: c.gaps };
  if (c.state === "fail" && claim.binding.kind === "semantic")
    return { ...entry, failure: priorFailure({ request: reference, claim: c }) };
  return;
}
