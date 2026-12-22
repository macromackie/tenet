import { recordConsultation } from "./consultations.ts";
import { preserve } from "./restore-failure.ts";
import { seed, prepare } from "./startup.ts";
import { HashMap, Option, Schema } from "effect";
import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Menu } from "../../tools/index.ts";
import type { ChecklistDoc } from "./checklist-document.ts";
import { pendingRequiredTargets } from "./probes.ts";
import type { Reply, Part, OpRecord } from "../evidence/evidence-records.ts";
import { Op, type Command } from "./commands.ts";
import { draft, type Work, type Tx } from "./transaction.ts";
import { inventory, live, pending } from "./coverage.ts";
import { rollup } from "./rollup.ts";
import { assign, settleBatch } from "./assignments.ts";
import { report, update } from "./decision-acceptance.ts";
import { reconcileBehavior } from "./behavior.ts";
import { probe } from "./findings.ts";
import { initial, gap } from "./initial-checklist.ts";
import { observe } from "./record-observations.ts";

export { initial };
type Replay = Extract<Command, { kind: "replay" }>;
function replay(tx: Tx, cmd: Replay) {
  const { proof, source, seal } = cmd;
  if (
    tx.doc.version ||
    proof.run !== source ||
    proof.phase !== "closed" ||
    !inventory(tx.plan, proof) ||
    !replayable(cmd)
  )
    return "Invalid replay";
  const copy = draft(tx.plan, tx.menu, proof, tx.op).doc;
  for (const c of copy.claims) {
    if (c.state === "unaffected") continue;
    if (c.state === "pass") c.state = "unchanged";
    c.origin ??= { run: source, manifest: seal, claim: c.id, evidence: [...c.evidence] };
    c.attempt = 0;
    c.why = [];
  }
  tx.doc.gaps = copy.gaps;
  tx.doc.claims = copy.claims;
  tx.claims = new Map(copy.claims.map((c) => [c.id, c]));
  tx.doc.findings = copy.findings;
  tx.doc.decisions = copy.decisions;
  tx.doc.proposals = copy.proposals;
  tx.doc.evidence = copy.evidence.map((e) => ({
    ...e,
    origin: e.origin ?? tx.claims.get(e.claim)?.origin ?? null,
  }));
  tx.doc.settledProbes = copy.settledProbes.map((p) => ({ ...p, hit: true }));
  return;
}
function hostAction(tx: Tx, cmd: Command) {
  if (tx.op.actor !== "host") return "Host only";
  const { doc } = tx;
  switch (cmd.kind) {
    case "prepare":
      return prepare(tx, cmd);
    case "meter":
      doc.activity = { ...doc.activity, spend: cmd.spend };
      return;
    case "begin":
      return begin(tx, cmd);
    case "gap":
      return recordGap(tx, cmd);
    case "replay":
      return replay(tx, cmd);
    case "probe":
      return probe(tx, cmd.target, cmd.object, cmd.receipt, cmd.hit);
    case "settleBatch":
      return settleBatch(tx, cmd.batch, cmd.answer, cmd.expired);
    case "close":
      return close(tx, cmd);
    default:
      return startup(tx, cmd);
  }
}
function wrongRoot(op: Op) {
  return op.actor === "root" && (op.conversation !== 1 || !op.task);
}
function apply(tx: Tx) {
  const { op, doc } = tx;
  const cmd = op.command;
  if (
    doc.phase === "closed" ||
    (doc.phase === "finishing" && !["close", "meter", "probe"].includes(cmd.kind))
  )
    return "Admission closed";
  if (wrongRoot(op)) return "Invalid root";
  if (cmd.kind === "report") return report(tx, cmd.batch, cmd.decisions);
  if (cmd.kind === "consult") return recordConsultation(tx, cmd.consultation);
  if (cmd.kind === "observe") return observe(tx, cmd);
  if (op.actor !== "root") return hostAction(tx, cmd);
  return root(tx, cmd);
}

// A retry can target either branch of a snapshot. Each append extends only its own index.
type Operations = ChecklistDoc["operations"];
const indexes = new WeakMap<Operations, HashMap.HashMap<string, OpRecord>>();
function operationIndex(operations: Operations) {
  return indexes.getOrInsertComputed(operations, () => {
    let keys = HashMap.empty<string, OpRecord>();
    for (const record of operations) {
      const { key } = record;
      if (!HashMap.has(keys, key)) keys = HashMap.set(keys, key, record);
    }
    return keys;
  });
}
function record(operations: Operations, { key, args }: Op, reply: Reply) {
  const entry = { key, args, reply };
  const next = [...operations, entry];
  indexes.set(next, HashMap.set(operationIndex(operations), key, entry));
  return next;
}
function refuse(doc: ChecklistDoc, error: string, op?: Op) {
  const reply: Reply = {
    ok: false,
    version: doc.version,
    changed: [],
    ids: [],
    outstanding: pending(doc),
    errors: [error],
  };
  if (op && doc.phase !== "closed") doc = { ...doc, operations: record(doc.operations, op, reply) };
  return { doc, reply };
}
function finish(tx: Tx) {
  const { command } = tx.op;
  if (command.kind !== "finish") return [];
  const outstanding = pending(tx.doc);
  if (!outstanding.length && !pendingRequiredTargets(tx.doc).length) tx.doc.phase = "finishing";
  else if (!command.accept.length && !command.decide.length) return null;
  return outstanding;
}

export const reduce = Object.assign(transition, { pendingRequiredTargets });
const decodeOp = Schema.decodeUnknownOption(Op, { onExcessProperty: "error" });

function transition(
  plan: ChecklistPlan,
  menu: Menu,
  doc: ChecklistDoc,
  op: Op,
): { doc: ChecklistDoc; reply: Reply } {
  if (decodeOp(op)._tag === "None") return refuse(doc, "Malformed operation");
  const previous = Option.getOrUndefined(HashMap.get(operationIndex(doc.operations), op.key));
  if (previous) {
    if (previous.args !== op.args) return refuse(doc, "Conflicting retry");
    return { doc, reply: previous.reply };
  }

  if (!inventory(plan, doc)) return refuse(doc, "Checklist inventory mismatch");
  const tx = draft(plan, menu, doc, op);
  const error = apply(tx);
  if (error) return refuse(doc, error, op);
  const changed = rollup(tx, doc);
  const outstanding = finish(tx);
  if (outstanding === null)
    return refuse(doc, "Finish requires all claims, challenges and required probes", op);

  tx.doc.version++;
  const reply: Reply = {
    ok: true,
    version: tx.doc.version,
    changed,
    ids: tx.ids,
    outstanding,
    errors: [],
  };
  tx.doc.operations = record(doc.operations, op, reply);
  return { doc: tx.doc, reply };
}

function replayable({ proof, escalation }: Replay) {
  if (escalation) return proof.claims.every((c) => c.settled);
  return (
    !proof.gaps.length && proof.rows.length && proof.claims.every((c) => c.complete && c.settled)
  );
}
function startup(tx: Tx, cmd: Command) {
  if (cmd.kind === "unaffected" || cmd.kind === "reuse" || cmd.kind === "invalidate")
    return seed(tx, cmd);
  return "Invalid host command";
}
function current(c: Work | undefined, p: Part): c is Work {
  return !!c && p.version === c.version && p.attempt === c.attempt && p.subjects === c.subjects;
}
function begin(tx: Tx, cmd: Extract<Command, { kind: "begin" }>) {
  for (const p of cmd.parts) {
    const c = tx.claims.get(p.claim);
    if (!current(c, p) || c.state !== "pending") return "Invalid begin";
    c.state = "running";
  }
  return;
}
function recordGap(tx: Tx, cmd: Extract<Command, { kind: "gap" }>) {
  const { doc } = tx;
  const p = cmd.part;
  if (!p && !cmd.gap.claim) {
    doc.gaps = [...doc.gaps, cmd.gap];
    return;
  }
  if (!p) return "Stale gap";
  const c = tx.claims.get(p.claim);
  if (!current(c, p) || c.id !== cmd.gap.claim || c.state === "pending") return "Stale gap";
  c.gaps.push(cmd.gap);
  return;
}
function close(tx: Tx, cmd: Extract<Command, { kind: "close" }>) {
  const { doc } = tx;
  doc.phase = "closed";
  reconcileBehavior(tx);
  for (const prior of cmd.failures ?? []) {
    const c = tx.claims.get(prior.claim.id);
    if (c) preserve({ tx, c, prior });
  }
  const gaps = [...doc.gaps, ...cmd.gaps];
  if (pendingRequiredTargets(doc).length) gaps.push(gap(null, "Outstanding required probes"));
  doc.gaps = gaps;
  for (const b of doc.batches)
    if (live(b)) {
      settleBatch(tx, b.id, null, true);
      for (const p of b.parts) {
        const claim = tx.claims.get(p.claim);
        if (claim && !claim.covered.includes(p.subjects))
          claim.gaps.push(gap(p.claim, "Unsettled assignment"));
      }
    }
  return;
}
function root(tx: Tx, cmd: Command) {
  if (cmd.kind === "assign") return assign(tx, cmd.batch);
  if (cmd.kind === "update" || cmd.kind === "finish")
    return update(tx, cmd.accept, cmd.decide, cmd.kind === "update" ? cmd.reopen : []);
  return "Root cannot execute " + cmd.kind;
}
