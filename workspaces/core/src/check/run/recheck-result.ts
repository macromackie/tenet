import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import type { CheckReport } from "../history/report-schemas.ts";
import { outcome } from "../checklist/rollup.ts";
import type { RecheckRequest } from "./reply-target.ts";

function escalate(result: NonNullable<CheckReport["recheck"]>) {
  const needed = "Change the code or ask the contract owner for a decision.";
  return {
    ...result,
    escalated: true,
    needed,
    reason: "Two challenges found no change in the evidence. " + needed,
    nextTarget: null,
  };
}
export function result({
  request,
  doc,
}: {
  request: RecheckRequest;
  doc: ChecklistDoc;
}): NonNullable<CheckReport["recheck"]> {
  const response = summary({ request, doc });
  return request.escalation ? escalate(response) : response;
}
function summary({
  request,
  doc,
}: {
  request: RecheckRequest;
  doc: ChecklistDoc;
}): NonNullable<CheckReport["recheck"]> {
  const { claims, target, inputsChanged, challenges, previousState } = request;
  const current = doc.claims.filter((c) => claims.includes(c.id));
  const state = current.length === claims.length ? outcome(current) : "inconclusive";
  const { finding, counterEvidence } = counter({ doc, request });
  const disposition = finding ? "refuted" : state === "pass" ? "accepted" : "unresolved";
  const needed = disposition === "unresolved" ? missing(current) : null;
  const reason = explanation({ finding, current, doc, needed });
  const handle = finding?.id ?? openHandle(current);
  return {
    target,
    inputsChanged,
    previousState,
    state,
    disposition,
    finding: finding?.id ?? null,
    reason,
    counterEvidence,
    needed,
    nextTarget: handle ? doc.run + "/" + handle : null,
    challenges,
    escalated: false,
  };
}

function openHandle(current: CheckReport["claims"]) {
  return current.find((c) => c.state === "inconclusive")?.handle;
}
function explanation({
  finding,
  current,
  doc,
  needed,
}: {
  finding: CheckReport["findings"][number] | undefined;
  current: CheckReport["claims"];
  doc: ChecklistDoc;
  needed: string | null;
}) {
  if (finding) return finding.observed + " " + finding.consequence;
  if (needed) return needed;
  const decisions = new Set(current.flatMap((c) => c.decisions));
  return (
    doc.decisions.find((d) => decisions.has(d.id) && d.outcome === "pass")?.reason ??
    "The required probes passed."
  );
}
function missing(current: CheckReport["claims"]) {
  return (
    current.flatMap((c) => c.gaps)[0]?.reason ??
    "Check the current scope and provide missing evidence."
  );
}
function counter({ doc, request }: { doc: ChecklistDoc; request: RecheckRequest }) {
  const { claims } = request;
  const related = doc.findings.filter((f) => f.claims.some((id) => claims.includes(id)));
  const finding =
    related.find((f) => f.fingerprint === request.findingFingerprint) ??
    related.find((f) => f.blocking);
  const counterEvidence = related.flatMap((f) =>
    f.location ? [{ ref: doc.run + "/" + f.id, path: f.location.path, line: f.location.line }] : [],
  );

  return { finding, counterEvidence };
}
