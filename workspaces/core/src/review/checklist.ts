import { Effect } from "effect";
import { decode } from "../check/index.ts";
import { claims, probes } from "./handles.ts";
import type { Call } from "./document.ts";
import { Page, page, result } from "./protocol.ts";

function listing(c: Call, input: typeof Page.Type) {
  const paths = new Map(c.job.plan.paths.map((p) => [p.id, p.paths]));
  return claims(c.job, c.doc, input.state).map(({ id, rule, claim, overlap }) => {
    const { row, clause, scope, cell } = rule;
    const pathsInScope = paths.get(rule.governed) ?? [];
    const governed = pathsInScope.slice(0, 5);
    if (pathsInScope.length > 5) governed.push("+" + (pathsInScope.length - 5));
    const targets = probes(c.job, rule.id).map((t) => t.id);
    return {
      id,
      row,
      clause,
      scope,
      overlap,
      state: claim.state,
      governed,
      cell: cell === "head/head" ? undefined : cell,
      refs: claim.evidence.length ? claim.evidence : undefined,
      probes: targets.length ? targets : undefined,
    };
  });
}
// Large batches often repeat the same five paths and probe list for every clause.
function compact(items: ReturnType<typeof listing>, cursor: number, budget: number) {
  const full = page(items, cursor, 120, budget);
  if (cursor >= items.length || full.complete || items.length - cursor > 120) return full;
  const groups = new Map<string, string>();
  const sets: Record<
    string,
    { paths: string[]; probes?: string[] | undefined; overlap?: string | undefined }
  > = {};
  const rows = items.slice(cursor).map(({ governed, probes, overlap, clause, ...row }) => {
    const key = JSON.stringify([governed, probes, overlap]);
    const name = groups.getOrInsertComputed(key, () => "G" + (groups.size + 1));
    sets[name] = { paths: governed, probes, overlap };
    const anchor = clause.startsWith(row.row + "#") ? clause.slice(row.row.length) : clause;
    return { ...row, clause: anchor, governed: [name] };
  });
  if (Buffer.byteLength(JSON.stringify({ items: rows, sets })) > budget) return full;
  return { items: rows, sets, complete: true, truncated: false, next: null, gaps: [] };
}
export const checklist = Effect.fn("tenet.review.checklist")(function* (c: Call, raw: unknown) {
  const input = yield* decode(Page, raw);
  const { doc } = c;
  const items = listing(c, input);
  const challenges = doc.proposals.filter((p) => p.status === "open").map((p) => p.id);
  const meta = {
    scope: c.job.plan.scope,
    version: doc.version,
    total: items.length,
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
