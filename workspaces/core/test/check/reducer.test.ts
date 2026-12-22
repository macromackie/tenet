import { Command } from "../../src/check/checklist/commands.ts";
import { Schema } from "effect";
import { initial } from "../../src/check/checklist/reducer.ts";
import { test, expect } from "bun:test";
import { type ChecklistPlan, type PlanClaim } from "../../src/contracts/index.ts";
import { type SubjectSet } from "../../src/contracts/planning/plan-schema.ts";
import { type Menu } from "../../src/tools/index.ts";
import { fingerprint, hashBytes } from "../../src/snapshot/index.ts";
import * as C from "../../src/check/index.ts";
function subjects(paths: string[]): SubjectSet {
  const members = paths.map((id) => ({
    id,
    path: id,
    target: id,
    symbol: null,
    ratchet: null,
    gap: null,
    role: "source",
  }));
  return { members, id: fingerprint(["subjects/2", members]) };
}
const both = subjects(["a", "b"]),
  a = subjects(["a"]),
  b = subjects(["b"]);
const id = fingerprint("claim");
const rule: PlanClaim = {
  id,
  row: "mail",
  clause: "mail#one",
  cell: "head/head",
  scope: "each",
  requirement: id,
  subjects: both.id,
  quantifier: "each",
  binding: { kind: "semantic" },
  policyPaths: ["policy"],
  governed: id,
  impact: id,
  disposition: "review",
  reason: null,
  blocking: true,
};
const plan: ChecklistPlan = {
  schema: "tenet.plan/3",
  paths: [{ id, paths: ["a", "b"] }],
  id,
  scope: "all",
  sets: [a, b, both],
  changes: [],
  gaps: [],
  claims: [rule],
  rows: [{ id: "mail", kind: "contract", owner: "team", removed: false, claims: [id] }],
};
const menu: Menu = { targets: [], consumers: [], digest: id };
const doc = initial("R1", id, plan, menu);
const p: C.Part = { claim: id, attempt: 0, version: 0, subjects: both.id };
const begin = C.host("R1", { kind: "begin", parts: [p] }, 1);
const running = C.reduce(plan, menu, doc, begin).doc;
function act(doc: C.ChecklistDoc, cmd: Command, conversation = 1) {
  const actor = conversation === 1 ? "root" : "worker";
  const op = C.operation(
    "R1",
    { actor, conversation, task: conversation, callId: "call", step: cmd, atMs: 10 },
    cmd,
  );
  return C.reduce(plan, menu, doc, op);
}
test("atomic duplicate, stale part, retry, conflicting key and child escalation", () => {
  const bad = C.host("R1", { kind: "begin", parts: [p, p] }, 1);
  const rejected = C.reduce(plan, menu, doc, bad);
  expect(rejected.reply.ok).toBeFalse();
  expect(rejected.doc.claims).toEqual(doc.claims);
  expect(C.reduce(plan, menu, running, begin).doc).toBe(running);
  expect(C.reduce(plan, menu, running, { ...bad, key: begin.key }).reply.ok).toBeFalse();
  expect(C.reduce(plan, menu, running, { ...begin, key: id }).reply.ok).toBeFalse();
  expect(act(running, { kind: "finish", accept: [], decide: [] }, 2).reply.ok).toBeFalse();
  expect(act(running, { kind: "finish", accept: [], decide: [] }).reply.outstanding).toEqual([id]);
  const duplicate = { ...running, rows: running.rows.map((r) => ({ ...r, claims: [id, id] })) };
  expect(act(duplicate, { kind: "finish", accept: [], decide: [] }).reply.ok).toBeFalse();
});
test("long histories index accepted and refused retries without changing prior snapshots", () => {
  let reads = 0;
  const first = running.operations[0];
  if (!first) throw Error("Missing begin");
  const tracked = {
    ...first,
    get key() {
      reads++;
      return begin.key;
    },
  };
  const prior = { ...running, operations: [tracked] };
  const before = JSON.stringify(prior);
  const stale = C.host("R1", begin.command, 2, "stale");
  const refused = C.reduce(plan, menu, prior, stale);
  expect(refused.reply.ok).toBeFalse();
  reads = 0;
  let next = refused.doc;
  for (let i = 0; i < 2048; i++) {
    const spend = { ...next.activity.spend, requests: i + 1 };
    const op = C.host("R1", { kind: "meter", spend }, i);
    next = C.reduce(plan, menu, next, op).doc;
  }
  expect(next.version).toBe(prior.version + 2048);
  expect(next.activity.spend.requests).toBe(2048);
  expect(C.reduce(plan, menu, next, begin).reply).toBe(first.reply);
  expect(C.reduce(plan, menu, next, stale).reply).toBe(refused.reply);
  const conflict = C.reduce(plan, menu, next, { ...stale, args: id });
  expect(conflict.reply.errors).toEqual(["Conflicting retry"]);
  expect(conflict.doc).toBe(next);
  expect(C.reduce(plan, menu, prior, stale).doc.operations).toHaveLength(2);
  expect(reads).toBe(0);
  expect(JSON.stringify(prior)).toBe(before);
  expect(refused.doc.operations).toHaveLength(2);
});
function assign(d: C.ChecklistDoc, parts: C.Part[], conversation = 2, proposal?: string) {
  return act(d, {
    kind: "assign",
    batch: {
      id: "B" + conversation,
      worker: "W" + conversation,
      role: "worker",
      effort: "low",
      parts,
      proposal: proposal ?? null,
      conversation,
      task: conversation,
      submission: proposal ? 3 : null,
      answer: null,
      status: "assigned",
      reports: [],
      deadlineMs: 100,
    },
  });
}
test("overlapping subsets, expiration and version fences", () => {
  const left = { ...p, subjects: a.id, version: 1 },
    right = { ...left, subjects: b.id };
  expect(assign(running, [p]).reply.ok).toBeFalse();
  expect(assign(running, [left, left]).reply.ok).toBeFalse();
  const first = assign(running, [left]);
  expect(first.reply.ok).toBeTrue();
  expect(assign(first.doc, [{ ...left, version: 2 }], 3).reply.ok).toBeFalse();
  expect(assign(first.doc, [{ ...right, version: 2 }], 3).reply.ok).toBeTrue();
  const expired = C.reduce(
    plan,
    menu,
    first.doc,
    C.host("R1", { kind: "settleBatch", batch: "B2", expired: true, answer: null }, 20),
  );
  expect(assign(expired.doc, [left], 4).reply.ok).toBeFalse();
});
const location = { path: "a", line: 1, column: 1, endLine: 1, endColumn: 2 };
const diagnostic = {
  subject: "a",
  anchor: "a",
  location,
  code: "violation",
  observed: "twice",
  expected: "once",
  consequence: "duplicate",
  guidance: "remove retry",
};
function observed(d: C.ChecklistDoc, conversation: number) {
  const evidence: C.Evidence[] = ["policy", "a"].map((path) => ({
    id: "ignored",
    kind: path === "a" ? "file" : "policy",
    claim: id,
    cell: "head/head",
    side: "head",
    source: id,
    location: { ...location, path },
    excerpt: hashBytes(Buffer.from(path)),
    conversation,
    task: conversation,
    call: "read",
    receipt: null,
    truncated: false,
    origin: null,
  }));
  const actor = conversation === 1 ? "root" : "worker";
  const op = C.operation(
    "R1",
    { actor, conversation, task: conversation, callId: "read", atMs: 1, step: "read" },
    { kind: "observe", evidence },
  );
  return C.reduce(plan, menu, d, op);
}
test("each names the member still missing evidence", () => {
  const read = observed(running, 1);
  const decision: C.Decision = {
    ...judgment(read.reply.ids),
    outcome: "pass",
    defects: [],
    counterexample: "No retry",
  };
  const result = act(read.doc, { kind: "finish", decide: [decision], accept: [] });
  expect(result.reply.errors[0]).toContain("uncovered members b");
});

function challengeFixture() {
  const { decision, part, other } = allegation();

  function confirm({ defect = diagnostic, doc = other.doc } = {}) {
    const op = C.operation(
      "R1",
      { actor: "worker", conversation: 2, task: 2, callId: "report", step: "report", atMs: 5 },
      {
        kind: "report",
        batch: "B2",
        decisions: [
          {
            ...decision,
            part,
            proposal: "V1",
            outcome: "proposeFailure",
            refs: other.reply.ids,
            defects: [defect],
          },
        ],
      },
    );
    return C.reduce(plan, menu, doc, op);
  }
  return { confirm, other };
}

test("a different defect on the same or adjacent line and a distant occurrence stay disputed", () => {
  const { confirm, other } = challengeFixture();
  const missingAuth = {
    ...diagnostic,
    code: "missing-auth",
    observed: "unauthenticated request accepted",
    consequence: "private data exposed",
  };
  for (const defect of [
    { ...diagnostic, location: { ...location, path: "b" } },
    { ...diagnostic, location: { ...location, line: 4, endLine: 4 } },
    { ...missingAuth, location: { ...location, line: 2, endLine: 2 } },
    missingAuth,
  ]) {
    const evidence = other.doc.evidence.map((e) =>
      e.conversation === 2 && e.kind === "file" ? { ...e, location: defect.location } : e,
    );
    const rejected = confirm({ defect, doc: { ...other.doc, evidence } });
    expect(rejected.doc.proposals[0]?.status).toBe("disputed");
    expect(rejected.doc.findings).toBeEmpty();
  }
});

test("independent corroboration requires the same cause and occurrence without suppressing a sibling gap", () => {
  const { confirm, other } = challengeFixture();
  const proposals = other.doc.proposals.map(({ locus, ...proposal }) => {
    void locus;
    return proposal;
  });
  const decode = Schema.decodeUnknownSync(C.StoredChecklist);
  expect(() => decode({ ...other.doc, proposals })).toThrow("Missing causal code");
  const renamed = { ...diagnostic, code: "renamed" };
  const confirmed = confirm({ defect: renamed });
  expect(confirmed.doc.proposals[0]?.status).toBe("confirmed");
  expect(confirmed.doc.findings[0]?.id).toBe("F1");
  const close = C.reduce(
    plan,
    menu,
    confirmed.doc,
    C.host("R1", { kind: "close", end: "cancelled", gaps: [] }, 30),
  );
  expect(close.doc.rows[0]).toMatchObject({ state: "fail", settled: true, complete: false });
  expect(close.doc.rows[0]?.elapsedMs).toBe(29);
});

function judgment(refs: readonly string[]) {
  return {
    part: { ...p, version: 2 },
    id: "ignored",
    worker: "ignored",
    proposal: null,
    receipts: [],
    refs,
    reason: "trace",
  };
}
function allegation() {
  const read = observed(running, 1);
  const decision: C.Decision = {
    ...judgment(read.reply.ids),
    outcome: "proposeFailure",
    defects: [diagnostic, { ...diagnostic, code: "second" }],
    counterexample: null,
  };
  const proposed = act(read.doc, { kind: "update", decide: [decision], accept: [], reopen: [] });
  expect(proposed.doc.proposals).toHaveLength(2);
  const part = { ...p, version: 3 };
  const assigned = assign(proposed.doc, [part], 2, "V1");
  const other = observed(assigned.doc, 2);
  return { decision, part, other };
}
