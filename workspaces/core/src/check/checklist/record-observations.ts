import { policySide } from "../evidence/equivalence.ts";
import { quoted, recordConsultation, recordDelivery } from "./consultations.ts";
import { contextReceipt } from "./probes.ts";
import type { Evidence } from "../evidence/evidence-records.ts";
import type { Command } from "./commands.ts";
import { live } from "./coverage.ts";
import type { Work, Tx } from "./transaction.ts";

export function observe(tx: Tx, cmd: Extract<Command, { kind: "observe" }>) {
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
  if (cmd.evidence.length) return append(tx, cmd.evidence, !!cmd.delivery);
  return;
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
  const assigned = new Set(b?.parts.map((part) => part.claim));
  const ids = new Set(tx.doc.evidence.map((ref) => ref.id));
  for (const e of refs) {
    const c = tx.claims.get(e.claim);
    if (!c || !bound(tx, c, e)) return "Invalid observation";
    if (actor !== "root" && !assigned.has(c.id)) return "Outside assignment";
    if (!location(tx, e)) return "Invalid location";
    const id = delivered ? e.id : "E" + (tx.doc.evidence.length + 1);
    if (ids.has(id)) return "Duplicate observation";
    ids.add(id);
    tx.doc.evidence.push({ ...e, id });
    c.evidence.push(id);
    tx.ids.push(id);
  }
  return;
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
  if (e.kind === "probe") return contextReceipt(tx, e);
  if (e.receipt) return false;
  if (e.kind === "policy") {
    const rule = tx.rules.get(e.claim);
    return rule && policySide(rule, e);
  }
  return e.kind !== "file" || !!e.location;
}
