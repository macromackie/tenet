import { policySide } from "./equivalence.ts";
import { quoted, recordConsultation, recordDelivery } from "./consultations.ts";
import { preserve } from "./reversal.ts";
import { seed, prepare } from "./startup.ts";
import { Schema } from "effect";
import type { ChecklistPlan } from "../contracts/index.ts";
import type { Menu } from "../tools/index.ts";

import type { ChecklistDoc } from "./types.ts";
import type { Reply, Evidence } from "./evidence.ts";
import { Op, type Command } from "./commands.ts";
import { draft, inventory, live, pending, type Work, type Tx } from "./coverage.ts";
import { rollup } from "./rollup.ts";
import { assign, report, settleBatch, update } from "./challenge.ts";
import { reconcileBehavior } from "./behavior.ts";
import { probe } from "./findings.ts";
import { initial, gap } from "./plan.ts";
export { initial };
function observe(tx: Tx, cmd: Extract<Command, { kind: "observe" }>) {
  for (const q of cmd.consultations ?? []) {
    const error = recordConsultation(tx, q);
    if (error) return error;
  }
  if (cmd.delivery) {
    const error = recordDelivery(tx, cmd.delivery, cmd.evidence);
    if (error) return error;
  }
  if (!cmd.delivery && cmd.evidence.some((e) => e.consultation && !quoted(tx, e)))
    return "Missing original delivery";
  return append(tx, cmd.evidence, !!cmd.delivery);
}
function append(tx: Tx, refs: readonly Evidence[], delivered: boolean) {
  const { actor, task, conversation } = tx.op;
  const b = tx.doc.batches.find(
    (b) =>
      b.conversation === conversation &&
      b.task === task &&
      b.role === actor &&
      live(b) &&
      tx.op.atMs < b.deadlineMs,
  );
  for (const e of refs) {
    const c = tx.claims.get(e.claim);
    if (!c || !bound(tx, c, e)) return "Invalid observation";
    if (actor !== "root" && !b?.parts.some((p) => p.claim === c.id)) return "Outside assignment";
    if (!location(tx, e)) return "Invalid location";
    const id = delivered ? e.id : "E" + (tx.doc.evidence.length + 1);
    if (tx.doc.evidence.some((ref) => ref.id === id)) return "Duplicate observation";
    tx.doc.evidence.push({ ...e, id });
    c.evidence.push(id);
    tx.ids.push(id);
  }
  return;
}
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
function refuse(doc: ChecklistDoc, error: string) {
  const reply: Reply = {
    ok: false,
    version: doc.version,
    changed: [],
    ids: [],
    outstanding: pending(doc),
    errors: [error],
  };
  return { doc, reply };
}
function allSettled(doc: ChecklistDoc) {
  return doc.activity.targets.every((id) => doc.settledProbes.some((p) => p.target === id));
}
function finish(tx: Tx) {
  if (tx.op.command.kind !== "finish") return [];
  const outstanding = pending(tx.doc);
  if (!outstanding.length && allSettled(tx.doc)) tx.doc.phase = "finishing";
  return outstanding;
}
export function reduce(
  plan: ChecklistPlan,
  menu: Menu,
  doc: ChecklistDoc,
  op: Op,
): { doc: ChecklistDoc; reply: Reply } {
  if (Schema.decodeUnknownOption(Op, { onExcessProperty: "error" })(op)._tag === "None")
    return refuse(doc, "Malformed operation");
  const old = doc.operations.find((o) => o.key === op.key);
  if (old)
    return old.args === op.args ? { doc, reply: old.reply } : refuse(doc, "Conflicting retry");
  if (!inventory(plan, doc)) return refuse(doc, "Checklist inventory mismatch");
  const tx = draft(plan, menu, doc, op);
  const error = apply(tx);
  const { key, args } = op;
  if (error) {
    const { reply } = refuse(doc, error);
    return {
      doc:
        doc.phase === "closed"
          ? doc
          : { ...doc, operations: [...doc.operations, { key, args, reply }] },
      reply,
    };
  }
  const changed = rollup(tx, doc);
  const outstanding = finish(tx);
  tx.doc.version++;
  const reply = {
    ok: true,
    version: tx.doc.version,
    changed,
    ids: tx.ids,
    outstanding,
    errors: [],
  };
  tx.doc.operations.push({ key, args, reply });
  return { doc: tx.doc, reply };
}

function bound(tx: Tx, c: Work, e: Evidence) {
  return (
    !c.settled &&
    c.state !== "pending" &&
    e.cell === c.cell &&
    !e.origin &&
    e.conversation === tx.op.conversation &&
    e.task === tx.op.task
  );
}
function location(tx: Tx, e: Evidence) {
  if (e.kind === "probe")
    return (
      !!e.receipt &&
      tx.doc.settledProbes.some(
        (p) =>
          p.object === e.receipt &&
          tx.menu.consumers.some(
            (u) => u.target === p.target && u.claim === e.claim && u.use === "context",
          ),
      )
    );
  if (e.receipt) return false;
  if (e.kind === "policy") {
    const rule = tx.rules.get(e.claim);
    return rule && policySide(rule, e);
  }
  return e.kind !== "file" || !!e.location;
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
function begin(tx: Tx, cmd: Extract<Command, { kind: "begin" }>) {
  for (const p of cmd.parts) {
    const c = tx.claims.get(p.claim);
    if (
      !c ||
      c.state !== "pending" ||
      p.version !== c.version ||
      p.attempt !== c.attempt ||
      p.subjects !== c.subjects
    )
      return "Invalid begin";
    c.state = "running";
  }
  return;
}
function recordGap(tx: Tx, cmd: Extract<Command, { kind: "gap" }>) {
  const { doc } = tx;
  const p = cmd.part;
  if (!p && !cmd.gap.claim) {
    doc.gaps.push(cmd.gap);
    return;
  }
  const c = p && tx.claims.get(p.claim);
  if (
    !c ||
    c.id !== cmd.gap.claim ||
    c.state === "pending" ||
    p.version !== c.version ||
    p.attempt !== c.attempt ||
    p.subjects !== c.subjects
  )
    return "Stale gap";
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
  doc.gaps.push(...cmd.gaps);
  if (doc.activity.targets.some((k) => !doc.settledProbes.some((p) => p.target === k)))
    doc.gaps.push(gap(null, "Outstanding required probes"));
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
  if (
    cmd.kind === "finish" &&
    !cmd.accept.length &&
    !cmd.decide.length &&
    (pending(tx.doc).length || !allSettled(tx.doc))
  )
    return "Finish requires all claims, challenges and required probes";
  if (cmd.kind === "update" || cmd.kind === "finish")
    return update(tx, cmd.accept, cmd.decide, cmd.kind === "update" ? cmd.reopen : []);
  return "Root cannot execute " + cmd.kind;
}
