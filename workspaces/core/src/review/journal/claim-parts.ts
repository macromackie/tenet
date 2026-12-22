import {
  part,
  type Batch,
  type ChecklistDoc,
  type Claim,
  type Op,
  type Part,
  type ReviewJob,
} from "../../check/index.ts";
import { resolve } from "./handles.ts";
import type { Input } from "./protocol.ts";

type Selection = string | NonNullable<typeof Input.Type.part>;
export function select(job: ReviewJob, doc: ChecklistDoc, input: Selection, batch?: Batch) {
  const ref = typeof input === "string" ? input : input.claim;
  const rule = resolve(job.plan.claims, ref);
  const claim = doc.claims.find((c) => c.id === rule?.id);
  if (!claim) return;
  if (typeof input !== "string") return { ...input, claim: claim.id };
  if (!batch) return part(claim);
  const assigned = batch.parts.filter((p) => p.claim === claim.id);
  return assigned.length === 1 ? assigned[0] : undefined;
}

// Versions advance on every observation. Never rebase through an ownership or decision change.
function observationsOnly(doc: ChecklistDoc, c: Claim, p: Part) {
  return (
    p.version >= 1 &&
    p.version < c.version &&
    c.version ===
      1 +
        doc.operations.filter(
          (op) => op.reply.ok && op.reply.ids.some((id) => c.evidence.includes(id)),
        ).length &&
    !c.attempt &&
    !c.gaps.length &&
    !c.decisions.length &&
    !doc.batches.some((b) => b.parts.some((x) => x.claim === c.id))
  );
}
export function current(doc: ChecklistDoc, p: Part) {
  const c = doc.claims.find((c) => c.id === p.claim);
  if (!c || c.settled || c.attempt !== p.attempt || !observationsOnly(doc, c, p)) return p;
  return { ...p, version: c.version };
}
export function reconcile(doc: ChecklistDoc, op: Op): Op {
  const command = op.command;
  if (op.actor !== "root" || (command.kind !== "finish" && command.kind !== "update")) return op;
  const decide = command.decide.map((d) => ({ ...d, part: current(doc, d.part) }));
  return { ...op, command: { ...command, decide } };
}
