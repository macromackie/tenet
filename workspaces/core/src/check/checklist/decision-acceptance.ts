import type { Batch, ChecklistDoc, Claim } from "./checklist-document.ts";
import type { Decision, Part } from "../evidence/evidence-records.ts";
import { available, live } from "./coverage.ts";
import { support } from "./decision-support.ts";
import type { Tx, Work } from "./transaction.ts";
import { bind } from "./observations.ts";
import { gap } from "./initial-checklist.ts";
import { latch } from "./findings.ts";
import { corroboration, locus, occurrence } from "../evidence/corroborate.ts";
import { fingerprint } from "../../snapshot/index.ts";
import { owned, semantic } from "./assignments.ts";

function record(tx: Tx, input: Decision, worker: string) {
  const decision = { ...input, worker, id: "D" + (tx.doc.decisions.length + 1) };
  tx.doc.decisions.push(decision);
  tx.ids.push(decision.id);
  return decision;
}
function propose(tx: Tx, claim: Work, decision: Decision) {
  for (const defect of decision.defects) {
    const key = occurrence(defect);
    if (
      tx.doc.proposals.some(
        (proposal) =>
          proposal.claim === claim.id &&
          proposal.occurrence === key &&
          proposal.status !== "refuted",
      )
    )
      return "Duplicate allegation";
    const id = "V" + (tx.doc.proposals.length + 1);
    tx.doc.proposals.push({
      id,
      claim: claim.id,
      decision: decision.id,
      occurrence: key,
      locus: locus(defect),
      primary: [...decision.refs],
      status: "open",
      challenge: null,
    });
    tx.ids.push(id);
  }
  return;
}
function challenge(tx: Tx, claim: Work, answer: ReturnType<typeof record>, batch: Batch) {
  const proposal = tx.doc.proposals.find(
    (item) => item.id === answer.proposal && item.id === batch.proposal && item.status === "open",
  );
  const originalDecision = tx.doc.decisions.find((decision) => decision.id === proposal?.decision);
  if (!proposal || !originalDecision || originalDecision.worker === answer.worker)
    return "Invalid challenge";

  const defect = corroboration({
    proposal,
    prior: originalDecision,
    answer,
    evidence: tx.doc.evidence,
  });
  proposal.challenge = answer.id;
  if (defect) {
    proposal.status = "confirmed";
    latch({
      tx,
      c: claim,
      diagnostic: defect,
      refs: [...proposal.primary, ...answer.refs],
      confirmedBy: [originalDecision.id, answer.id],
      basis: "inconclusive",
      confirmed: true,
    });
    if (!claim.covered.includes(answer.part.subjects)) claim.covered.push(answer.part.subjects);
  } else if (answer.outcome === "pass") {
    proposal.status = "refuted";
    claim.attempt++;
  } else {
    proposal.status = "disputed";
    const reason = answer.defects.length ? "Different occurrence or mechanism" : answer.reason;
    claim.gaps.push(gap(claim.id, reason, "disputed"));
  }
  answer.outcome = proposal.status;
  claim.decisions.push(answer.id);
  return;
}

function assessment(decision: Decision) {
  const allowedOutcome = ["pass", "inconclusive", "proposeFailure"].includes(decision.outcome);
  const proposesFailure = decision.outcome === "proposeFailure";
  const hasDefects = decision.defects.length > 0;
  return allowedOutcome && proposesFailure === hasDefects;
}

export function report(tx: Tx, id: string, decisions: readonly Decision[]) {
  const batch = tx.doc.batches.find((item) => item.id === id);
  const { actor, conversation, task, atMs } = tx.op;
  if (
    !decisions.length ||
    !batch ||
    !live(batch) ||
    batch.role !== actor ||
    batch.conversation !== conversation ||
    batch.task !== task ||
    atMs >= batch.deadlineMs
  )
    return "Inactive assignment";
  return submissions(tx, batch, decisions);
}
function submissions(tx: Tx, batch: Tx["doc"]["batches"][number], decisions: readonly Decision[]) {
  const known = new Set(tx.doc.evidence.map((e) => e.id));
  for (const input of decisions) {
    if (input.refs.some((ref) => !known.has(ref))) return "Unknown observation";
    const issue = submit(tx, batch, input);
    if (issue) return issue;
  }
  return;
}
function submit(tx: Tx, batch: Tx["doc"]["batches"][number], input: Decision) {
  const { conversation } = batch;
  if (!assessment(input) || input.proposal !== batch.proposal) return "Unexpected review decision";
  const claim = tx.claims.get(input.part.claim);
  const same = (part: Part) => fingerprint(part) === fingerprint(input.part);
  if (
    !claim ||
    !batch.parts.some(same) ||
    claim.attempt !== input.part.attempt ||
    tx.doc.decisions.some((decision) => batch.reports.includes(decision.id) && same(decision.part))
  )
    return "Stale or duplicate part";
  const bound = bind(tx, batch, claim, input);
  const error = support(tx, claim, bound, conversation);
  if (error) return error;
  const decision = record(tx, bound, batch.worker);
  batch.reports.push(decision.id);
  batch.status = "reported";
  if (batch.proposal) return challenge(tx, claim, decision, batch);
  if (decision.outcome === "proposeFailure") return propose(tx, claim, decision);
  return;
}
function apply(claim: Work, decision: Decision) {
  claim.decisions.push(decision.id);
  if (decision.outcome === "pass") claim.covered.push(decision.part.subjects);
  if (decision.outcome === "inconclusive") claim.gaps.push(gap(claim.id, decision.reason));
}
function accept(tx: Tx, id: string) {
  const decision = tx.doc.decisions.find((item) => item.id === id);
  if (!decision) return "Unknown decision";
  const claim = tx.claims.get(decision.part.claim);
  const batch = claim && availableReport(tx.doc, claim, decision);
  if (!batch || !claim) return "Invalid decision handle";
  const issue = support(tx, claim, decision, batch.conversation);
  if (issue) return issue;
  apply(claim, decision);
  return;
}
export function update(
  tx: Tx,
  ids: readonly string[],
  direct: readonly Decision[],
  reopen: readonly Part[],
) {
  const taken = owned(tx);
  for (const id of ids) {
    const error = accept(tx, id);
    if (error) return error;
  }
  for (const input of direct) {
    const issue = directDecision(tx, input, taken);
    if (issue) return issue;
  }
  for (const part of reopen) {
    const claim = tx.claims.get(part.claim);
    if (!claim || !available(tx, claim, part, taken) || claim.findings.length)
      return "Cannot reopen part";
    claim.attempt++;
  }
  return;
}

function directDecision(tx: Tx, input: Decision, taken: Part[]) {
  const claim = tx.claims.get(input.part.claim);
  if (
    !claim ||
    input.proposal ||
    !assessment(input) ||
    !semantic(tx, claim) ||
    !available(tx, claim, input.part, taken) ||
    tx.doc.proposals.some((proposal) => proposal.claim === claim.id && proposal.status === "open")
  )
    return "Unavailable decision part";
  const error = support(tx, claim, input, 1);
  if (error) return error;
  const decision = record(tx, input, "root");
  if (decision.outcome === "proposeFailure") {
    const issue = propose(tx, claim, decision);
    if (issue) return issue;
  }
  taken.push(decision.part);
  apply(claim, decision);
  return;
}

export function availableReport(doc: ChecklistDoc, claim: Claim, decision: Decision) {
  if (
    !["pass", "inconclusive"].includes(decision.outcome) ||
    claim.settled ||
    claim.decisions.includes(decision.id) ||
    decision.part.claim !== claim.id ||
    claim.covered.includes(decision.part.subjects) ||
    claim.attempt !== decision.part.attempt
  )
    return;
  const index = doc.batches.findIndex((item) => item.reports.includes(decision.id));
  const batch = doc.batches[index];
  if (!batch || batch.proposal) return;
  const taken = doc.batches
    .slice(index + 1)
    .some(
      (batch) =>
        !batch.proposal &&
        batch.parts.some(
          (part) =>
            part.claim === claim.id &&
            (part.subjects === claim.subjects ||
              decision.part.subjects === claim.subjects ||
              part.subjects === decision.part.subjects),
        ),
    );
  return taken ? undefined : batch;
}
