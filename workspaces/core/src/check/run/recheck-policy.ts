import type { Location } from "../../tools/index.ts";
import type { Claim, ChecklistDoc, PriorFailure } from "../checklist/checklist-document.ts";
import type { RecheckRequest } from "./reply-target.ts";
import { reason } from "../history/invalidation.ts";
import type { ChecklistPlan, PlanClaim } from "../../contracts/index.ts";
import type { Startup } from "../checklist/commands.ts";

function priorFailure({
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

export function targeted({
  request,
  plan,
  claim,
}: {
  request: RecheckRequest | null;
  plan: ChecklistPlan["id"];
  claim: PlanClaim;
}): Startup | undefined {
  if (!request) return;
  if (request.claims.includes(claim.id))
    return {
      kind: "invalidate",
      claim: claim.id,
      why: [reason("Caller requested a recheck of " + request.target)],
    };
  if (request.inputsChanged) return;
  return retained({ request, claim, plan });
}
function retained({
  request,
  claim,
  plan,
}: {
  request: RecheckRequest;
  claim: PlanClaim;
  plan: ChecklistPlan["id"];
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
