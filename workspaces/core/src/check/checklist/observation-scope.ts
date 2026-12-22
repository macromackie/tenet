import type { ChecklistPlan } from "../../contracts/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import { journalList } from "./journal-list.ts";
import type { ChecklistDoc, Batch, Claim } from "./checklist-document.ts";
import type { Command } from "./commands.ts";
import type { Consultation } from "../evidence/consultation-records.ts";

function index(plan: ChecklistPlan, doc: ChecklistDoc) {
  const rows = new Map<Digest, number[]>();
  for (const [i, r] of doc.rows.entries())
    for (const id of r.claims) rows.getOrInsertComputed(id, () => []).push(i);
  const claims = new Map(doc.claims.map((v, i) => [v.id, i]));
  const rules = new Map(plan.claims.map((c) => [c.id, c]));
  const byBatch = Map.groupBy(doc.batches, (b) => b.id);
  const byClaim = new Map<Digest, Batch[]>();
  for (const b of doc.batches)
    for (const p of b.parts) byClaim.getOrInsertComputed(p.claim, () => []).push(b);
  return { claims, rows, rules, byBatch, byClaim };
}
type Index = ReturnType<typeof index>;
const indexes = new WeakMap<ChecklistDoc, Index>();

function touched(cmd: Command, ix: Index) {
  switch (cmd.kind) {
    case "assign":
      return cmd.batch.parts.map((p) => p.claim);
    case "report":
    case "settleBatch":
      return (ix.byBatch.get(cmd.batch) ?? []).flatMap((b) => b.parts.map((p) => p.claim));
    case "update":
      return [...cmd.decide.map((d) => d.part.claim), ...cmd.reopen.map((p) => p.claim)];
    case "gap":
      return cmd.part ? [cmd.part.claim] : [];
    case "observe":
      return cmd.evidence.map((e) => e.claim);
    default:
      return [];
  }
}

function references(cmd: Command, prior: Consultation[]) {
  if (cmd.kind === "consult") return [cmd.consultation];
  if (cmd.kind === "observe" && cmd.consultations) return [...prior, ...cmd.consultations];
  return prior;
}

// Settlement needs every sibling in each affected row. Authorization also reads
// claims and assignments referenced by the consultation, even for empty results.
function selection(doc: ChecklistDoc, cmd: Command, prior: Consultation[], ix: Index) {
  const changed = touched(cmd, ix);
  const positions = new Set(changed.flatMap((id) => ix.rows.get(id) ?? []));
  const rowIndices = [...positions].sort((a, b) => a - b);
  const rows = rowIndices.flatMap((i) => doc.rows[i] ?? []);
  const required = new Set(changed);
  for (const row of rows) for (const id of row.claims) required.add(id);
  const refs = references(cmd, prior);
  for (const q of refs) for (const c of q.claims) required.add(c.claim);
  const claimIndices = [...required].flatMap((id) => ix.claims.get(id) ?? []);
  const claims = claimIndices.flatMap((i) => doc.claims[i] ?? []);
  const rules = claims.flatMap((c) => ix.rules.get(c.id) ?? []);
  return { rows, claims, rules, claimIndices, rowIndices, refs, changed };
}

function relevantBatches(ix: Index, selected: ReturnType<typeof selection>) {
  const batches = new Set<Batch>();
  for (const q of selected.refs) {
    if (!q.assignment) continue;
    for (const b of ix.byBatch.get(q.assignment) ?? []) batches.add(b);
  }
  for (const c of selected.claims) for (const b of ix.byClaim.get(c.id) ?? []) batches.add(b);
  return [...batches];
}

function replace<T>(base: readonly T[], indices: number[], values: readonly T[]) {
  if (!indices.length) return base;
  const result = base.slice();
  for (const [i, k] of indices.entries()) {
    const item = values[i];
    if (item !== undefined) result[k] = item;
  }
  return result;
}

const claimEvidence = journalList<string>();

// Observations only append IDs. Keep previous evidence out of the draft so a
// single heavily investigated claim doesn't copy its entire history on every read.
function appendEvidence(before: Claim[], after: readonly Claim[]) {
  return after.map((claim, i) => {
    const old = before[i];
    if (!old) return claim;
    if (!claim.evidence.length) return old;
    let evidence = old.evidence;
    for (const id of claim.evidence) evidence = claimEvidence.append(evidence, id);
    return { ...claim, evidence };
  });
}

export function scope(plan: ChecklistPlan, doc: ChecklistDoc, cmd: Command, prior: Consultation[]) {
  const ix = indexes.getOrInsertComputed(doc, () => index(plan, doc));
  const selected = selection(doc, cmd, prior, ix);
  const { claims, rows, rules, claimIndices, rowIndices, changed } = selected;
  const changeBatches =
    cmd.kind === "assign" || cmd.kind === "settleBatch" || cmd.kind === "report";
  const review = changeBatches || cmd.kind === "update";
  return {
    // Frozen plans keep their expanded tables and schema non-enumerable.
    plan: { ...plan, schema: plan.schema, sets: plan.sets, paths: plan.paths, claims: rules, rows },
    doc: {
      ...doc,
      claims: cmd.kind === "observe" ? claims.map((c) => ({ ...c, evidence: [] })) : claims,
      rows,
      consultations: prior,
      deliveries: [],
      operations: [],
      findings: [],
      decisions: review ? doc.decisions : [],
      gaps: [],
      batches: review ? doc.batches : relevantBatches(ix, selected),
    },
    commit(merged: { -readonly [K in keyof ChecklistDoc]: ChecklistDoc[K] }, next: ChecklistDoc) {
      if (changed.length) {
        const updated = cmd.kind === "observe" ? appendEvidence(claims, next.claims) : next.claims;
        merged.claims = replace(doc.claims, claimIndices, updated);
        merged.rows = replace(doc.rows, rowIndices, next.rows);
      }
      if (cmd.kind === "update" || cmd.kind === "report") {
        merged.decisions = next.decisions;
        merged.proposals = next.proposals;
      }
      if (changeBatches) merged.batches = next.batches;
      else indexes.set(merged, ix);
    },
  };
}
