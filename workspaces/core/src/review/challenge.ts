import { part, type Batch, type ChecklistDoc, type ReviewJob } from "../check/index.ts";
import type { Delegate } from "./protocol.ts";
import { select, current } from "./parts.ts";
import { handle, probes, required, subjects } from "./handles.ts";
import { redact } from "./errors.ts";
export function challengeParts(doc: ChecklistDoc, id: string) {
  const proposal = doc.proposals.find((p) => p.id === id && p.status === "open");
  const claim = doc.claims.find((c) => c.id === proposal?.claim);
  const decision = doc.decisions.find((d) => d.id === proposal?.decision);
  if (!claim || !decision) return [];
  return [{ ...part(claim), subjects: decision.part.subjects }];
}
export function batch(
  job: ReviewJob,
  doc: ChecklistDoc,
  input: typeof Delegate.Type,
  task: number,
  conversation: number,
): Batch | undefined {
  const n = doc.batches.length + 1;
  const reviewer = input.role === "reviewer";
  const parts = [];
  if (reviewer) {
    for (const target of "claims" in input ? input.claims : input.parts) {
      const p = select(job, doc, target);
      if (!p) return;
      parts.push(current(doc, p));
    }
  }
  return {
    id: "B" + n,
    worker: "W" + n,
    task,
    conversation,
    role: input.role,
    status: "assigned",
    parts: reviewer ? parts : challengeParts(doc, input.proposal),
    proposal: reviewer ? null : input.proposal,
    deadlineMs: doc.activity.deadlineMs,
    submission: null,
    answer: null,
    reports: [],
  };
}
export function assignment(job: ReviewJob, doc: ChecklistDoc, b: Batch) {
  const primary = doc.proposals.find((p) => p.id === b.proposal)?.primary ?? [];
  const spans = doc.evidence
    .filter((e) => primary.includes(e.id) && e.kind === "file" && e.location)
    .map((e) => e.location);
  const changed = new Set(
    job.project.revision.changes.flatMap((c) => [c.before?.path, c.after?.path]),
  );
  const work = b.parts.map((part) => {
    const rule = job.plan.claims.find((x) => x.id === part.claim);
    const claim = doc.claims.find((x) => x.id === part.claim);
    const members = subjects(job, part.subjects);
    const id = handle(job.plan.claims, part.claim);
    const edited = members.filter((m) => m.path && changed.has(m.path));
    return {
      claim: id,
      row: rule?.row,
      clause: rule?.clause,
      cell: rule?.cell,
      policyPaths: rule?.policyPaths,
      subjects: (edited.length ? edited : members).slice(0, 3),
      changed: edited.length,
      read: { kind: "subjects", claim: id },
      count: members.length,
      quantifier: rule?.quantifier,
      tools: probes(job, part.claim),
      required: claim && required(job, claim),
    };
  });
  return redact(JSON.stringify({ batch: b.id, scope: job.plan.scope, work, spans }));
}
