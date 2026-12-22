import { Effect } from "effect";
import {
  decode,
  availableReport,
  missingEvidence,
  type ChecklistDoc,
  type ReviewJob,
  type Claim,
} from "../../check/index.ts";
import {
  claims,
  planIndex,
  pendingProbes,
  undeliveredReceipts,
  probes,
  policyInfo,
  preview,
  handle,
  sides,
} from "../journal/handles.ts";
import { Page, page, result, type Call } from "../journal/protocol.ts";

export function acceptableIds(doc: ChecklistDoc) {
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  return doc.decisions
    .filter((d) => {
      const claim = claims.get(d.part.claim);
      return claim && availableReport(doc, claim, d);
    })
    .map((d) => d.id);
}

export function actions(
  doc: ChecklistDoc,
  pending: ReturnType<typeof pendingProbes>,
  limit = 4096,
) {
  const acceptableDecisions = acceptableIds(doc);
  const settled = new Set(doc.claims.flatMap((c) => c.decisions));
  for (const p of doc.proposals) if (p.status !== "open") settled.add(p.decision);
  const state = {
    version: doc.version,
    refuted: doc.proposals.filter((p) => p.status === "refuted").map((p) => p.id),
    disputed: doc.proposals.filter((p) => p.status === "disputed").map((p) => p.id),
    confirmed: doc.proposals.filter((p) => p.status === "confirmed").map((p) => p.id),
    settledDecisions: [...settled],
    acceptableDecisions,
    openProposals: doc.proposals.filter((p) => p.status === "open").map((p) => p.id),
    pendingProbes: pending.map((p) => p.id),
  };
  if (Buffer.byteLength(JSON.stringify(state)) <= limit) return state;
  return {
    version: doc.version,
    moreActions: true,
    refuted: state.refuted.slice(-64),
    disputed: state.disputed.slice(-64),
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
  evidence: ChecklistDoc["evidence"],
) {
  const refs = evidence.filter(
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
  const { paths } = planIndex(job.plan);
  const byClaim = Map.groupBy(doc.evidence, (e) => e.claim);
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
      ...diagnostics(job, doc, claim, rule, byClaim.get(claim.id) ?? []),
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
  const unread = undeliveredReceipts(c);
  const receipts = page(unread, input.receiptCursor, 50, 1024);
  if (receipts.gaps.length) return result({ complete: false, gaps: receipts.gaps });
  const meta = {
    scope: c.job.plan.scope,
    ...actions(doc, pending),
    total: items.length,
    probes: page(pending, 0, 50, 4096).items,
    undeliveredReceipts: receipts.items,
    undeliveredCount: unread.length,
    nextReceipt: receipts.next,
    probeCount: pending.length,
    challenges: challenges.slice(0, 50),
    challengeCount: challenges.length,
    activity: activity(c, pending.length),
  };
  const budget = 16100 - Buffer.byteLength(JSON.stringify(meta));
  return result({ ...compact(items, input.cursor ?? 0, budget), ...meta });
});
function activity(c: Call, pending: number) {
  const { targets, spend, maxUsd, maxTokens, deadlineMs, ...rest } = c.doc.activity;
  void targets;
  return {
    ...rest,
    spend,
    remaining: {
      tokens: Math.max(0, maxTokens - spend.tokens),
      usd: Math.max(0, maxUsd - spend.usd),
      ms: Math.max(0, deadlineMs - c.api.now()),
    },
    pending,
  };
}
