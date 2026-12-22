import type { Batch } from "./checklist-document.ts";
import type { Part } from "../evidence/evidence-records.ts";
import { available, live } from "./coverage.ts";
import type { Tx, Work } from "./transaction.ts";

export function owned(tx: Tx) {
  return tx.doc.batches
    .filter((batch) => live(batch) && !batch.proposal)
    .flatMap((batch) => batch.parts);
}
function assignable(tx: Tx, batch: Batch) {
  return (
    batch.parts.length &&
    batch.deadlineMs > tx.op.atMs &&
    batch.status === "assigned" &&
    batch.answer === null &&
    !batch.reports.length &&
    batch.conversation > 1 &&
    batch.task
  );
}
function validChallenge(tx: Tx, batch: Batch, claim: Work, part: Part) {
  const { doc } = tx;
  const proposal = doc.proposals.find(
    (item) => item.id === batch.proposal && item.claim === claim.id && item.status === "open",
  );
  const originalDecision = doc.decisions.find((decision) => decision.id === proposal?.decision);
  if (
    !proposal ||
    part.attempt !== claim.attempt ||
    part.version !== claim.version ||
    batch.parts.length !== 1 ||
    part.subjects !== originalDecision?.part.subjects ||
    doc.batches.some((x) => live(x) && x.proposal === proposal.id)
  )
    return false;
  return true;
}
export function assign(tx: Tx, batch: Batch) {
  const { doc } = tx;
  if (!assignable(tx, batch)) return "Invalid assignment";
  if (
    doc.batches.some(
      (x) =>
        x.id === batch.id ||
        x.conversation === batch.conversation ||
        x.task === batch.task ||
        x.worker === batch.worker,
    )
  )
    return "Duplicate assignment";
  const taken = owned(tx);
  for (const part of batch.parts) {
    const claim = tx.claims.get(part.claim);
    if (!claim || !semantic(tx, claim)) return "Unknown semantic claim";
    if (batch.proposal) {
      if (!validChallenge(tx, batch, claim, part)) return "Invalid challenge";
    } else if (!reviewable(tx, batch, part, claim, taken)) return "Overlapping or stale assignment";
    taken.push(part);
  }
  doc.batches.push({ ...batch, parts: [...batch.parts], reports: [] });
  return;
}
export function settleBatch(tx: Tx, id: string, answer: number | null, expired: boolean) {
  const batch = tx.doc.batches.find((batch) => batch.id === id);
  if (!batch || !live(batch)) return "Unknown active batch";
  batch.status = expired ? "expired" : "done";
  batch.answer = answer;
  if (expired)
    for (const part of batch.parts) {
      const claim = tx.claims.get(part.claim);
      // Batch status fences late reports. Only a wholly unreported claim needs a new attempt.
      const reported = tx.doc.decisions.some(
        (decision) =>
          batch.reports.includes(decision.id) &&
          decision.part.claim === part.claim &&
          decision.part.subjects === part.subjects,
      );
      if (claim && !reported && part.subjects === claim.subjects && claim.attempt === part.attempt)
        claim.attempt++;
    }
  return;
}
export function semantic(tx: Tx, claim: Work) {
  return tx.rules.get(claim.id)?.binding.kind === "semantic";
}
function reviewable(tx: Tx, batch: Batch, part: Part, claim: Work, taken: Part[]) {
  return (
    !batch.proposal &&
    available(tx, claim, part, taken) &&
    !tx.doc.proposals.some((proposal) => proposal.claim === claim.id && proposal.status === "open")
  );
}
