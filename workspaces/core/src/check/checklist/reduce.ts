import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Menu } from "../../tools/index.ts";
import type { ChecklistDoc } from "./checklist-document.ts";
import { Schema } from "effect";
import { Op } from "./commands.ts";
import type { Gap, OpRecord, Evidence, Decision } from "../evidence/evidence-records.ts";
import type { Consultation, Delivery } from "../evidence/consultation-records.ts";
import { journalList } from "./journal-list.ts";
import { reduce as full } from "./reducer.ts";
import { scope } from "./observation-scope.ts";

const operations = journalList<OpRecord>((r) => r.key);
const gaps = journalList<Gap>();
const consultations = journalList<Consultation>((q) => q.id);
const deliveries = journalList<Delivery>();
const evidence = journalList<Evidence>((e) => e.id);
const verified = new WeakMap<ChecklistDoc, ChecklistPlan>();

function delivered(doc: ChecklistDoc, cmd: Extract<Op["command"], { kind: "observe" }>) {
  const prior: Consultation[] = [];
  if (!cmd.delivery || cmd.consultations?.some((q) => q.kind === "probe")) return;
  for (const id of cmd.delivery.consultations) {
    const q = doc.consultations && consultations.find(doc.consultations, id);
    if (q?.kind === "probe") return;
    if (q) prior.push(q);
  }
  if (cmd.evidence.some((e) => evidence.find(doc.evidence, e.id))) return;
  return { prior, refs: [] };
}

// A probe may rewrite earlier evidence. A challenge or a shared citation may
// create findings or allocate new evidence IDs. Keep those on the whole document.
function decisionScope(doc: ChecklistDoc, decisions: readonly Decision[]) {
  for (const d of decisions) {
    if (d.proposal || d.refs.some((id) => evidence.find(doc.evidence, id)?.claim !== d.part.claim))
      return;
  }
  const refs = evidence.select(
    doc.evidence,
    decisions.flatMap((d) => d.refs),
  );
  if (refs) return { prior: [], refs };
  return;
}

function selected(doc: ChecklistDoc, cmd: Op["command"]) {
  switch (cmd.kind) {
    case "observe":
      return delivered(doc, cmd);
    case "report":
      return decisionScope(doc, cmd.decisions);
    case "update": {
      if (cmd.accept.length) return;
      return decisionScope(doc, cmd.decide);
    }
    case "consult":
    case "meter":
    case "gap":
    case "assign":
    case "settleBatch":
      return { prior: [], refs: [] };
    default:
      return;
  }
}

function mergeLogs(doc: ChecklistDoc, next: ChecklistDoc, prior: number) {
  const merged = { ...doc, version: next.version, activity: next.activity };
  for (const q of next.consultations?.slice(prior) ?? [])
    merged.consultations = consultations.append(merged.consultations ?? [], q);
  for (const d of next.deliveries ?? [])
    merged.deliveries = deliveries.append(merged.deliveries ?? [], d);
  for (const g of next.gaps) merged.gaps = gaps.append(merged.gaps, g);
  return merged;
}

function incremental(plan: ChecklistPlan, menu: Menu, doc: ChecklistDoc, op: Op) {
  const selection = selected(doc, op.command);
  if (!selection) return;
  const { prior, refs } = selection;
  const part = scope(plan, doc, op.command, prior);
  const { doc: next, reply } = full(part.plan, menu, { ...part.doc, evidence: refs }, op);
  if (!reply.ok) return;
  const merged = mergeLogs(doc, next, prior.length);
  for (const e of next.evidence.slice(refs.length))
    merged.evidence = evidence.append(merged.evidence, e);
  part.commit(merged, next);
  return { doc: merged, reply };
}

const valid = Schema.decodeUnknownOption(Op, { onExcessProperty: "error" });

function transition(
  plan: ChecklistPlan,
  menu: Menu,
  doc: ChecklistDoc,
  op: Op,
): ReturnType<typeof full> {
  if (valid(op)._tag === "None") return full(plan, menu, doc, op);
  const previous = operations.find(doc.operations, op.key);
  if (previous && previous.args === op.args) return { doc, reply: previous.reply };
  if (previous || doc.phase === "closed") {
    const { reply } = full(plan, menu, { ...doc, operations: previous ? [previous] : [] }, op);
    return { doc, reply };
  }
  return advance(plan, menu, doc, op);
}

// Only a successful whole-inventory transition establishes a trusted starting point.
// External snapshots and different plan objects must pass that check again.
function advance(
  plan: ChecklistPlan,
  menu: Menu,
  doc: ChecklistDoc,
  op: Op,
): ReturnType<typeof full> {
  const known = verified.get(doc) === plan;
  const result = known ? incremental(plan, menu, doc, op) : undefined;
  const current = result ?? full(plan, menu, { ...doc, operations: [] }, op);
  const { reply } = current;
  if (!reply.ok && !current.doc.operations.length) return { doc, reply };
  const log = operations.append(doc.operations, { key: op.key, args: op.args, reply });
  const next = result?.doc ?? { ...current.doc };
  next.operations = log;
  if (next.phase === "closed") materialize(next);
  if (reply.ok || known) verified.set(next, plan);
  return { doc: next, reply };
}

function materialize(next: { -readonly [K in keyof ChecklistDoc]: ChecklistDoc[K] }) {
  next.operations = [...next.operations];
  if (next.consultations) next.consultations = [...next.consultations];
  if (next.deliveries) next.deliveries = [...next.deliveries];
}

export const reduce = Object.assign(transition, {
  pendingRequiredTargets: full.pendingRequiredTargets,
});
