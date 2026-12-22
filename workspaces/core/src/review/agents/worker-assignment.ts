import { claimById, evidenceById } from "../journal/checklist-index.ts";
import { part, type Batch, type ChecklistDoc, type ReviewJob } from "../../check/index.ts";
import type { Delegate } from "../journal/protocol.ts";
import { select, current } from "../journal/claim-parts.ts";
import {
  handle,
  changedPaths,
  resolve,
  policyInfo,
  probes,
  required,
  subjects,
  sides,
} from "../journal/handles.ts";
function challengeParts(doc: ChecklistDoc, id: string) {
  const proposal = doc.proposals.find((p) => p.id === id && p.status === "open");
  const claim = claimById(doc, proposal?.claim);
  const decision = doc.decisions.find((d) => d.id === proposal?.decision);
  if (!claim || !decision) return [];
  return [{ ...part(claim), subjects: decision.part.subjects }];
}
export function batchDeadline({ startedMs, deadlineMs }: ReviewJob["lease"]) {
  return deadlineMs - startedMs > 40_000 ? deadlineMs - 25_000 : deadlineMs;
}
export function assignmentInput(request: typeof Delegate.Type, defaultEffort: string) {
  return { ...request, effort: request.effort ?? defaultEffort };
}
type AssignmentInput = ReturnType<typeof assignmentInput>;
export function batch(
  job: ReviewJob,
  doc: ChecklistDoc,
  input: AssignmentInput,
  task: number,
  conversation: number,
): Batch | undefined {
  const n = doc.batches.length + 1;
  const verification = "proposal" in input;
  const parts = [];
  if (!verification) {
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
    role: "worker",
    effort: input.effort,
    status: "assigned",
    parts: verification ? challengeParts(doc, input.proposal) : parts,
    proposal: verification ? input.proposal : null,
    deadlineMs: batchDeadline(job.lease),
    submission: null,
    answer: null,
    reports: [],
  };
}
function locations(job: ReviewJob, doc: ChecklistDoc, b: Batch) {
  const primary = doc.proposals.find((p) => p.id === b.proposal)?.primary ?? [];
  const spans = primary.flatMap((id) => {
    const e = evidenceById(doc, id);
    return e?.kind === "file" && e.location ? [e.location] : [];
  });
  for (const trigger of job.triggers ?? []) {
    if (trigger.location && b.parts.some((p) => trigger.claims.includes(p.claim)))
      spans.push(trigger.location);
  }
  return spans;
}
export function assignment(
  job: ReviewJob,
  doc: ChecklistDoc,
  b: Batch,
  key: (path: string) => string,
) {
  const spans = locations(job, doc, b);
  const changed = changedPaths(job);
  const work = b.parts.map((part) => {
    const rule = resolve(job.plan.claims, part.claim);
    const claim = claimById(doc, part.claim);
    if (!rule || !claim) return;
    const members = subjects(job, part.subjects);
    const targets = required(job, claim);
    const id = handle(job.plan.claims, part.claim);
    const edited = members.filter((m) => m.path && changed.has(m.path));
    const equivalence = policyInfo(rule);
    return {
      claim: id,
      row: rule.row,
      clause: rule.clause,
      cell: rule.cell,
      ...sides(rule),
      scope: rule.scope,
      policyPaths: rule.policyPaths.slice(0, 5).map(key),
      equivalence: equivalence && {
        ...equivalence,
        policies: equivalence.policies.map((p) => ({ ...p, path: key(p.path) })),
      },
      receipts: claim.receipts,
      subjects: (edited.length ? edited : members)
        .slice(0, 3)
        .map(({ id, path }) => ({ id, path: path && key(path) })),
      changed: edited.length,
      read: { kind: "subjects", claim: id },
      count: members.length,
      quantifier: rule.quantifier,
      tools: probes(job, part.claim)
        .filter((p) => !targets.includes(p.id))
        .map((p) => ({ ...p, use: "context" })),
      required: targets,
    };
  });
  return { batch: b.id, scope: job.plan.scope, work, spans };
}

export function compact(
  job: ReviewJob,
  child: {
    batch: string;
    unfinished: string[];
    reports: ChecklistDoc["decisions"];
    proposals: ChecklistDoc["proposals"];
    expired: boolean;
    reason: unknown;
  },
) {
  const reports = child.reports.map(
    ({ id, part, outcome, reason, refs, counterexample, equivalence, defects }) => ({
      id,
      claim: handle(job.plan.claims, part.claim),
      outcome,
      reason,
      refs,
      counterexample,
      equivalence,
      defects,
    }),
  );
  const proposals = child.proposals.map(({ id, claim, status, decision }) => ({
    id,
    claim: handle(job.plan.claims, claim),
    status,
    decision,
  }));
  return { ...child, reports, proposals };
}
