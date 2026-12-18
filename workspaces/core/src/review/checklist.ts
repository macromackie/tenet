import { Effect } from "effect";
import {
  decode,
  availableReport,
  missingEvidence,
  type ChecklistDoc,
  type ReviewJob,
  type Claim,
} from "../check/index.ts";
import { claims, pendingProbes, probes, policyInfo, preview, handle, sides } from "./handles.ts";
import type { Call } from "./document.ts";
import { Page, page, result } from "./protocol.ts";

export function actions(job: ReviewJob, doc: ChecklistDoc) {
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  const acceptableDecisions = doc.decisions
    .filter((d) => {
      const claim = claims.get(d.part.claim);
      return claim && availableReport(doc, claim, d);
    })
    .map((d) => d.id);
  const settled = new Set(doc.claims.flatMap((c) => c.decisions));
  for (const p of doc.proposals) if (p.status !== "open") settled.add(p.decision);
  const state = {
    version: doc.version,
    confirmed: doc.proposals.filter((p) => p.status === "confirmed").map((p) => p.id),
    settledDecisions: [...settled],
    acceptableDecisions,
    openProposals: doc.proposals.filter((p) => p.status === "open").map((p) => p.id),
    pendingProbes: pendingProbes(job, doc).map((p) => p.id),
  };
  if (Buffer.byteLength(JSON.stringify(state)) <= 4096) return state;
  return {
    version: doc.version,
    moreActions: true,
    confirmed: state.confirmed.slice(-64),
    settledDecisions: state.settledDecisions.slice(-64),
    acceptableDecisions: acceptableDecisions.slice(0, 64),
    openProposals: state.openProposals.slice(0, 64),
    pendingProbes: state.pendingProbes.slice(0, 64),
  };
}

function diagnostics(
  job: ReviewJob,
  doc: ChecklistDoc,
  claim: Claim,
  rule: ReviewJob["plan"]["claims"][number],
) {
  const refs = doc.evidence.filter(
    (e) =>
      e.claim === claim.id &&
      e.conversation === 1 &&
      !e.origin &&
      (e.attempt ?? claim.attempt) === claim.attempt &&
      e.kind !== "probe",
  );
  const requiredReceipts = claim.required.map((target) => ({
    target: handle(job.probes.menu.targets, target, "P"),
    receipt: doc.settledProbes.find((p) => p.target === target)?.object ?? null,
  }));
  const decisions = doc.decisions.filter((d) => availableReport(doc, claim, d)).map((d) => d.id);
  const openProposals = doc.proposals
    .filter((p) => p.claim === claim.id && p.status === "open")
    .map((p) => p.id);
  return {
    missingEvidence: missingEvidence(job.plan, rule, refs),
    validRefs: refs.map(({ id, kind, side, location }) => ({
      id,
      kind,
      side,
      path: location?.path,
    })),
    requiredReceipts,
    decisions,
    openProposals,
  };
}
export function listing(job: ReviewJob, doc: ChecklistDoc, state?: Claim["state"]) {
  const paths = new Map(job.plan.paths.map((p) => [p.id, p.paths]));
  return claims(job, doc, state).map(({ id, rule, claim, overlap }) => {
    const { row, clause, scope, cell } = rule;
    const governed = preview(paths.get(rule.governed) ?? []);
    const targets = probes(job, rule.id).map((t) => t.id);
    return {
      id,
      row,
      clause,
      scope,
      overlap,
      state: claim.state,
      governed,
      cell,
      ...sides(rule),
      policyPaths: preview(rule.policyPaths),
      equivalence: policyInfo(rule),
      probes: targets.length ? targets : undefined,
      ...diagnostics(job, doc, claim, rule),
    };
  });
}

function compact(items: ReturnType<typeof listing>, cursor: number, budget: number) {
  const full = page(items, cursor, 120, budget);
  if (cursor >= items.length || full.complete || items.length - cursor > 120) return full;
  const groups = new Map<string, string>();
  const sets: Record<string, object> = {};
  const rows = items
    .slice(cursor)
    .map(({ governed, id, row, clause, scope, state, ...details }) => {
      const key = JSON.stringify([governed, details]);
      const name = groups.getOrInsertComputed(key, () => "G" + (groups.size + 1));
      sets[name] = { paths: governed, ...details };
      const anchor = clause.startsWith(row + "#") ? clause.slice(row.length) : clause;
      return { id, row, scope, state, clause: anchor, governed: [name] };
    });
  if (Buffer.byteLength(JSON.stringify({ items: rows, sets })) > budget) return full;
  return { items: rows, sets, complete: true, truncated: false, next: null, gaps: [] };
}
export const checklist = Effect.fn("tenet.review.checklist")(function* (c: Call, raw: unknown) {
  const input = yield* decode(Page, raw);
  const { doc } = c;
  const items = listing(c.job, doc, input.state);
  const challenges = doc.proposals.filter((p) => p.status === "open").map((p) => p.id);
  const pending = pendingProbes(c.job, doc);
  const meta = {
    scope: c.job.plan.scope,
    ...actions(c.job, doc),
    total: items.length,
    probes: pending.slice(0, 50),
    probeCount: pending.length,
    challenges: challenges.slice(0, 50),
    challengeCount: challenges.length,
    activity: activity(c),
  };
  const budget = 16100 - Buffer.byteLength(JSON.stringify(meta));
  return result({ ...compact(items, input.cursor ?? 0, budget), ...meta });
});
function activity(c: Call) {
  const { targets, spend, maxUsd, maxTokens, deadlineMs, ...rest } = c.doc.activity;
  return {
    ...rest,
    spend,
    remaining: {
      tokens: Math.max(0, maxTokens - spend.tokens),
      usd: Math.max(0, maxUsd - spend.usd),
      ms: Math.max(0, deadlineMs - c.api.now()),
    },
    pending: targets.filter((t) => !c.doc.settledProbes.some((p) => p.target === t)).length,
  };
}

function pendingClaims(doc: ChecklistDoc) {
  const busy = new Set(
    doc.batches
      .filter((b) => b.status === "assigned" || b.status === "reported")
      .flatMap((b) => b.parts.map((p) => p.claim)),
  );
  for (const p of doc.proposals) if (p.status === "open") busy.add(p.claim);
  const current = new Map(doc.claims.map((c) => [c.id, c]));
  for (const d of doc.decisions) {
    const c = current.get(d.part.claim);
    if (c && availableReport(doc, c, d)) busy.add(c.id);
  }
  return new Set(doc.claims.filter((c) => !c.settled && !busy.has(c.id)).map((c) => c.id));
}
export function pendingGroups({
  job,
  doc,
  rows,
  partition,
}: Pick<Call, "job" | "doc"> & {
  rows?: readonly string[] | undefined;
  partition?: "auto" | "claim" | undefined;
}) {
  const selected = new Set(rows);
  const pending = pendingClaims(doc);
  const groups = new Map<string, string[]>();
  for (const [i, rule] of job.plan.claims.entries()) {
    if (!pending.has(rule.id) || rule.binding.kind !== "semantic") continue;
    if (selected.size && !selected.has(rule.row)) continue;
    const key = partition === "auto" ? rule.row : rule.id;
    groups.getOrInsertComputed(key, () => []).push("C" + (i + 1));
  }
  return [...groups.values()];
}
