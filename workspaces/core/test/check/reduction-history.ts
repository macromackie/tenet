import { initial, reduce as reference } from "../../src/check/checklist/reducer.ts";
import { gap } from "../../src/check/checklist/initial-checklist.ts";
import type { Command } from "../../src/check/checklist/commands.ts";
import type { ChecklistPlan, PlanClaim } from "../../src/contracts/index.ts";
import { fingerprint } from "../../src/snapshot/index.ts";
import * as C from "../../src/check/index.ts";

const id = fingerprint("history");
export const menu = { digest: id, consumers: [], targets: [] };
const claims = Array.from({ length: 549 })
  .keys()
  .map((i): PlanClaim => ({
    id: fingerprint(i),
    row: "row" + (i % 98),
    clause: "rule#" + i,
    cell: "head/head",
    scope: "each",
    requirement: id,
    subjects: id,
    quantifier: "each",
    binding: { kind: "semantic" },
    policyPaths: ["policy"],
    governed: id,
    impact: id,
    disposition: "review",
    reason: null,
    blocking: true,
  }))
  .toArray();
export const plan: ChecklistPlan = {
  schema: "tenet.plan/3",
  id,
  scope: "all",
  sets: [],
  paths: [],
  changes: [],
  gaps: [],
  claims,
  rows: Array.from({ length: 98 })
    .keys()
    .map((i) => ({
      id: "row" + i,
      kind: "contract" as const,
      owner: "team",
      removed: false,
      claims: claims.filter((c) => c.row === "row" + i).map((c) => c.id),
    }))
    .toArray(),
};
export const start = initial("R1", id, plan, menu);
function send(command: Command, step: string, conversation = 1) {
  const actor = conversation === 1 ? "root" : "worker";
  return C.operation(
    "R1",
    { actor, conversation, task: conversation, callId: step, step, atMs: 10 },
    command,
  );
}
function read(i: number, claim: C.Claim, conversation: number) {
  const call = "read" + i;
  const identity = {
    run: "R1",
    plan: id,
    conversation,
    task: conversation,
    call,
    owner: conversation,
    assignment: "B" + conversation,
    request: id,
  };
  const body: Omit<C.Consultation, "id"> = {
    ...identity,
    nestedTask: null,
    innerCall: null,
    claims: [{ claim: claim.id, attempt: 0 }],
    kind: "file",
    side: "head",
    source: id,
    domain: id,
    artifact: id,
    outcome: "complete",
    path: "a",
  };
  const consultation = { ...body, id: C.consultationId(body) };
  return { identity, consultation };
}
export function observation(i: number, claim: C.Claim, conversation: number): [C.Op, C.Op] {
  const { identity, consultation } = read(i, claim, conversation);
  const { call } = identity;
  const evidence: C.Evidence = {
    id: "E" + (i + 1),
    claim: claim.id,
    cell: claim.cell,
    kind: "file",
    side: "head",
    source: id,
    location: { path: "a", line: 1, column: 1, endLine: 1, endColumn: 2 },
    excerpt: id,
    conversation,
    task: conversation,
    call,
    receipt: null,
    truncated: false,
    origin: null,
    consultation: consultation.id,
    attempt: 0,
  };
  const delivery = {
    ...identity,
    consultations: [consultation.id],
    text: id,
    refs: [evidence.id],
    producer: call,
    handle: null,
    cursor: null,
  };
  return [
    send({ kind: "consult", consultation }, call, conversation),
    send({ kind: "observe", delivery, evidence: [evidence] }, "observe" + i, conversation),
  ];
}
export function assign(claim: C.Claim, conversation: number) {
  const batch: C.Batch = {
    id: "B" + conversation,
    worker: "W" + conversation,
    role: "worker",
    effort: "low",
    parts: [{ ...C.part(claim), version: 1 }],
    proposal: null,
    conversation,
    task: conversation,
    submission: null,
    answer: null,
    status: "assigned",
    reports: [],
    deadlineMs: 100,
  };
  return send({ kind: "assign", batch }, batch.id);
}
function history() {
  const ops = [C.host("R1", { kind: "begin", parts: start.claims.map(C.part) }, 1)];
  const workers = start.claims.slice(0, 144);
  for (const [i, c] of workers.entries()) ops.push(assign(c, i + 2));
  for (let round = 0; round < 22; round++)
    for (const [i, c] of workers.entries())
      ops.push(...observation(round * workers.length + i, c, i + 2));
  for (const [i] of workers.entries())
    ops.push(
      C.host("R1", { kind: "settleBatch", batch: "B" + (i + 2), answer: 1, expired: false }, 15),
    );
  for (const [i, c] of start.claims.slice(0, 452).entries()) {
    const part = { ...C.part(c), version: i < workers.length ? 25 : 1 };
    const decision: C.Decision = {
      part,
      id: "input",
      worker: "root",
      proposal: null,
      outcome: "inconclusive",
      reason: "Missing coverage",
      counterexample: null,
      refs: [],
      receipts: [],
      defects: [],
    };
    ops.push(send({ kind: "update", accept: [], decide: [decision], reopen: [] }, "update" + i));
  }
  while (ops.length < 9999)
    ops.push(
      C.host("R1", { kind: "gap", part: null, gap: gap(null, "Missing input " + ops.length) }, 20),
    );
  ops.push(C.host("R1", { kind: "close", end: "deadline", gaps: [] }, 30));
  return ops;
}

export function measure(reduce: typeof C.reduce, ops = history()) {
  const t = performance.now();
  let doc = start;
  for (const op of ops) {
    const next = reduce(plan, menu, doc, op);
    if (!next.reply.ok) throw Error(op.command.kind + " " + next.reply.errors.join(","));
    doc = next.doc;
  }
  return { doc, ms: performance.now() - t };
}

// Run this file directly to compare both reducers on the same prebuilt requests.
if (import.meta.main) {
  const ops = history();
  const before = measure(reference, ops);
  const after = measure(C.reduce, ops);
  if (JSON.stringify(before.doc) !== JSON.stringify(after.doc))
    throw Error("Checklist JSON mismatch");
  if (!Buffer.from(C.bytes(before.doc)).equals(C.bytes(after.doc))) throw Error("Archive mismatch");
  console.log({
    operations: ops.length,
    beforeMs: before.ms,
    afterMs: after.ms,
    speedup: before.ms / after.ms,
  });
}
