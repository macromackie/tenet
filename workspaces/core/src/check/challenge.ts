import type { Batch, ChecklistDoc, Claim } from "./types.ts";
import type { Decision, Part } from "./evidence.ts";
import { available, live, support, type Tx, type Work } from "./coverage.ts";
import { bind } from "./observations.ts";
import { gap } from "./plan.ts";
import { latch, locus, matchesProposal, occurrence } from "./findings.ts";
import { fingerprint } from "../snapshot/index.ts";
function owned(tx: Tx) {
  return tx.doc.batches.filter((b) => live(b) && b.role === "reviewer").flatMap((b) => b.parts);
}
function assignable(tx: Tx, b: Batch) {
  return (
    b.parts.length &&
    b.deadlineMs > tx.op.atMs &&
    b.status === "assigned" &&
    b.answer === null &&
    !b.reports.length &&
    b.conversation > 1 &&
    b.task
  );
}
function validChallenge(tx: Tx, b: Batch, c: Work, part: Part) {
  const { doc } = tx;
  const v = doc.proposals.find(
    (x) => x.id === b.proposal && x.claim === c.id && x.status === "open",
  );
  const original = doc.decisions.find((d) => d.id === v?.decision);
  if (
    !v ||
    part.attempt !== c.attempt ||
    part.version !== c.version ||
    b.parts.length !== 1 ||
    part.subjects !== original?.part.subjects ||
    doc.batches.some((x) => live(x) && x.proposal === v.id)
  )
    return false;
  return true;
}
export function assign(tx: Tx, b: Batch) {
  const { doc } = tx;
  if (!assignable(tx, b)) return "Invalid assignment";
  if (
    doc.batches.some(
      (x) =>
        x.id === b.id ||
        x.conversation === b.conversation ||
        x.task === b.task ||
        x.worker === b.worker,
    )
  )
    return "Duplicate assignment";
  const taken = owned(tx);
  for (const part of b.parts) {
    const c = tx.claims.get(part.claim);
    if (!c || !semantic(tx, c)) return "Unknown semantic claim";
    if (b.role === "challenger") {
      if (!validChallenge(tx, b, c, part)) return "Invalid challenge";
    } else if (!reviewable(tx, b, part, c, taken)) return "Overlapping or stale assignment";
    taken.push(part);
  }
  doc.batches.push({ ...b, parts: [...b.parts], reports: [] });
  return;
}
export function settleBatch(tx: Tx, id: string, answer: number | null, expired: boolean) {
  const b = tx.doc.batches.find((b) => b.id === id);
  if (!b || !live(b)) return "Unknown active batch";
  b.status = expired ? "expired" : "done";
  b.answer = answer;
  if (expired)
    for (const p of b.parts) {
      const c = tx.claims.get(p.claim);
      // Batch status fences late reports. Only a wholly unreported claim needs a new attempt.
      const reported = tx.doc.decisions.some(
        (d) =>
          b.reports.includes(d.id) && d.part.claim === p.claim && d.part.subjects === p.subjects,
      );
      if (c && !reported && p.subjects === c.subjects && c.attempt === p.attempt) c.attempt++;
    }
  return;
}
function record(tx: Tx, input: Decision, worker: string) {
  const d = { ...input, worker, id: "D" + (tx.doc.decisions.length + 1) };
  tx.doc.decisions.push(d);
  tx.ids.push(d.id);
  return d;
}
function propose(tx: Tx, c: Work, d: Decision) {
  for (const defect of d.defects) {
    const key = occurrence(defect);
    if (
      tx.doc.proposals.some(
        (p) => p.claim === c.id && p.occurrence === key && p.status !== "refuted",
      )
    )
      return "Duplicate allegation";
    const id = "V" + (tx.doc.proposals.length + 1);
    tx.doc.proposals.push({
      id,
      claim: c.id,
      decision: d.id,
      occurrence: key,
      locus: locus(defect),
      primary: [...d.refs],
      status: "open",
      challenge: null,
    });
    tx.ids.push(id);
  }
  return;
}
function independent(a: Decision, b: Decision) {
  return a.worker !== b.worker && b.defects.length === Number(b.outcome === "confirmed");
}
function challenge(tx: Tx, c: Work, d: Decision, b: Batch) {
  const v = tx.doc.proposals.find(
    (x) => x.id === d.proposal && x.id === b.proposal && x.status === "open",
  );
  const prior = tx.doc.decisions.find((x) => x.id === v?.decision);
  if (!v || !prior || !independent(prior, d)) return "Invalid challenge";
  v.challenge = d.id;
  if (d.outcome === "confirmed") {
    const defect = d.defects[0];
    if (!defect || !matchesProposal(v, c.id, defect)) return "Different occurrence or mechanism";
    v.status = "confirmed";
    latch({
      tx,
      c,
      diagnostic: defect,
      refs: [...v.primary, ...d.refs],
      confirmedBy: [prior.id, d.id],
      basis: "inconclusive",
      confirmed: true,
    });
    if (!c.covered.includes(d.part.subjects)) c.covered.push(d.part.subjects);
  } else if (d.outcome === "refuted") {
    v.status = "refuted";
    c.attempt++;
  } else if (d.outcome === "disputed") {
    v.status = "disputed";
    c.gaps.push(gap(c.id, d.reason, "disputed"));
  } else return "Unexpected challenge decision";
  c.decisions.push(d.id);
  return;
}
function reviewer(d: Decision) {
  return (
    !d.proposal &&
    ["pass", "inconclusive", "proposeFailure"].includes(d.outcome) &&
    (d.outcome === "proposeFailure") === d.defects.length > 0
  );
}
export function report(tx: Tx, id: string, decisions: readonly Decision[]) {
  const b = tx.doc.batches.find((b) => b.id === id);
  const { actor, conversation, task, atMs } = tx.op;
  if (
    !decisions.length ||
    !b ||
    !live(b) ||
    b.role !== actor ||
    b.conversation !== conversation ||
    b.task !== task ||
    atMs >= b.deadlineMs
  )
    return "Inactive assignment";
  return submissions(tx, b, decisions);
}
function submissions(tx: Tx, b: Tx["doc"]["batches"][number], decisions: readonly Decision[]) {
  const known = new Set(tx.doc.evidence.map((e) => e.id));
  for (const input of decisions) {
    if (input.refs.some((ref) => !known.has(ref))) return "Unknown observation";
    const issue = submit(tx, b, input);
    if (issue) return issue;
  }
  return;
}
function submit(tx: Tx, b: Tx["doc"]["batches"][number], input: Decision) {
  const { conversation, role: actor } = b;
  const c = tx.claims.get(input.part.claim);
  const same = (p: Part) => fingerprint(p) === fingerprint(input.part);
  if (
    !c ||
    !b.parts.some(same) ||
    c.attempt !== input.part.attempt ||
    tx.doc.decisions.some((d) => b.reports.includes(d.id) && same(d.part))
  )
    return "Stale or duplicate part";
  const bound = bind(tx, b, c, input);
  const error = support(tx, c, bound, conversation);
  if (error) return error;
  const d = record(tx, bound, b.worker);
  b.reports.push(d.id);
  b.status = "reported";
  if (actor === "challenger") return challenge(tx, c, d, b);
  if (!reviewer(d)) return "Unexpected review decision";
  if (d.outcome === "proposeFailure") return propose(tx, c, d);
  return;
}
function apply(c: Work, d: Decision) {
  c.decisions.push(d.id);
  if (d.outcome === "pass") c.covered.push(d.part.subjects);
  if (d.outcome === "inconclusive") c.gaps.push(gap(c.id, d.reason));
}
function accept(tx: Tx, id: string) {
  const d = tx.doc.decisions.find((d) => d.id === id);
  if (!d) return "Unknown decision";
  const c = tx.claims.get(d.part.claim);
  const b = c && availableReport(tx.doc, c, d);
  if (!b || !c) return "Invalid decision handle";
  const issue = support(tx, c, d, b.conversation);
  if (issue) return issue;
  apply(c, d);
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
  for (const p of reopen) {
    const c = tx.claims.get(p.claim);
    if (!c || !available(tx, c, p, taken) || c.findings.length) return "Cannot reopen part";
    c.attempt++;
  }
  return;
}

function directDecision(tx: Tx, input: Decision, taken: Part[]) {
  const c = tx.claims.get(input.part.claim);
  if (
    !c ||
    !reviewer(input) ||
    !semantic(tx, c) ||
    !available(tx, c, input.part, taken) ||
    tx.doc.proposals.some((v) => v.claim === c.id && v.status === "open")
  )
    return "Unavailable decision part";
  const error = support(tx, c, input, 1);
  if (error) return error;
  const d = record(tx, input, "root");
  if (d.outcome === "proposeFailure") {
    const issue = propose(tx, c, d);
    if (issue) return issue;
  }
  taken.push(d.part);
  apply(c, d);
  return;
}

function semantic(tx: Tx, c: Work) {
  return tx.rules.get(c.id)?.binding.kind === "semantic";
}
function reviewable(tx: Tx, b: Batch, p: Part, c: Work, taken: Part[]) {
  return (
    !b.proposal &&
    available(tx, c, p, taken) &&
    !tx.doc.proposals.some((v) => v.claim === c.id && v.status === "open")
  );
}

export function availableReport(doc: ChecklistDoc, c: Claim, d: Decision) {
  if (
    !["pass", "inconclusive"].includes(d.outcome) ||
    c.settled ||
    c.decisions.includes(d.id) ||
    d.part.claim !== c.id ||
    c.covered.includes(d.part.subjects) ||
    c.attempt !== d.part.attempt
  )
    return;
  const index = doc.batches.findIndex((b) => b.reports.includes(d.id));
  const batch = doc.batches[index];
  if (!batch || batch.role !== "reviewer") return;
  const taken = doc.batches
    .slice(index + 1)
    .some(
      (b) =>
        b.role === "reviewer" &&
        b.parts.some(
          (p) =>
            p.claim === c.id &&
            (p.subjects === c.subjects ||
              d.part.subjects === c.subjects ||
              p.subjects === d.part.subjects),
        ),
    );
  return taken ? undefined : batch;
}
