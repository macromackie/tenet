import { collected, type CheckDiagnostics } from "./diagnostics.ts";
import { Effect } from "effect";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import type { Lease } from "./history.ts";
import { CheckReport, type ChecklistDoc, type Counts } from "./types.ts";
import { decode, problem } from "./errors.ts";
import { inventory } from "./coverage.ts";
import { outcome } from "./rollup.ts";
export type End = CheckReport["end"];
export function exitCode(end: End, fail: boolean, complete: boolean): CheckReport["exit"] {
  if (end === "cancelled") return 130;
  if (end === "failed") return 3;
  if (fail) return 1;
  return complete ? 0 : 2;
}
export function totals(doc: ChecklistDoc): Counts {
  const counts = {
    total: doc.rows.length,
    pass: 0,
    fail: 0,
    inconclusive: 0,
    unaffected: 0,
    unchanged: 0,
  };
  for (const row of doc.rows)
    if (row.state !== "running" && row.state !== "pending") counts[row.state]++;
  return counts;
}
export function consistent(plan: ChecklistPlan, doc: ChecklistDoc) {
  if (doc.phase !== "closed" || !inventory(plan, doc) || doc.claims.some((c) => !c.settled))
    return false;
  const index = new Map(doc.claims.map((c) => [c.id, c]));
  return doc.rows.every((r) => {
    const claims = r.claims.flatMap((id) => index.get(id) ?? []);
    return (
      r.settled &&
      r.state !== "pending" &&
      r.state !== "running" &&
      r.state === outcome(claims) &&
      r.complete === claims.every((c) => c.complete)
    );
  });
}
type ReportInput = {
  project: Project;
  plan: ChecklistPlan;
  lease: Lease;
  doc: ChecklistDoc;
  end: End;
  stale: boolean;
  replayedFrom: string | null;
  elapsedMs: number;
  maintenance?: CheckReport["maintenance"];
  joins: number;
  diagnostics: CheckDiagnostics | null | undefined;
};
function notices(doc: ChecklistDoc, stale: boolean) {
  const advisories: string[] = [];
  const debt = doc.settledProbes.reduce((sum, p) => sum + (p.inherited ?? 0), 0);
  if (debt)
    advisories.push(
      `${debt} inherited rule violation${debt === 1 ? "" : "s"}. Run tenet check --all for the full backlog.`,
    );
  if (stale)
    advisories.push("Checkout changed during this run. Results describe the frozen snapshot.");
  return advisories;
}
function details({ doc, end, stale, joins }: ReportInput) {
  const gaps = [
    ...new Map(
      [...doc.gaps, ...doc.claims.flatMap((c) => c.gaps)].map((g) => [JSON.stringify(g), g]),
    ).values(),
  ];
  const advisories = notices(doc, stale);
  const complete =
    end === "finished" && !gaps.length && !!doc.rows.length && doc.rows.every((r) => r.complete);
  const counts = totals(doc);
  const hits = doc.settledProbes.filter((p) => p.hit).length;
  const probes = {
    targets: doc.activity.targets,
    receipts: doc.settledProbes.map((p) => p.object),
    launches: doc.settledProbes.length - hits,
    hits,
    joins,
  };
  return {
    end,
    stale,
    gaps,
    counts,
    probes,
    advisories,
    complete,
    completeness_reason: complete
      ? null
      : (gaps.find((g) => ["provider", "turn_limit", "abandoned"].includes(g.code))?.reason ??
        gaps[0]?.reason ??
        end),
    exit: exitCode(end, counts.fail > 0, complete),
  };
}
export const report = Effect.fn("tenet.check.report")(function* (input: ReportInput) {
  const { project, plan, lease, doc, replayedFrom, elapsedMs, diagnostics } = input;
  if (!consistent(plan, doc)) return yield* problem("Invalid terminal checklist");
  const { run, id, previous } = lease;
  const { baseSha, headSha, base, head } = project.revision;
  const summary = details(input);
  if (
    plan.scope === "changed" &&
    !project.revision.changes.some(
      (c) => c.before?.lane === "ordinary" || c.after?.lane === "ordinary",
    ) &&
    plan.claims.every((c) => c.disposition === "unaffected") &&
    !project.comparisonGaps.length
  )
    summary.advisories.push(
      "No changes against " + doc.activity.comparison + ". Use --all for whole-tree coverage.",
    );
  return yield* decode(CheckReport, {
    schema: "tenet.check/3",
    run,
    id,
    previous,
    replayedFrom,
    scope: plan.scope,
    baseSha,
    headSha,
    base: base.id,
    head: head.id,
    seed: project.seed?.snapshot.id ?? null,
    plan: plan.id,
    policy: { base: project.base.policy.digest, head: project.head.policy.digest },
    rows: doc.rows,
    claims: doc.claims,
    findings: doc.findings,
    ...summary,
    ...(input.maintenance ? { maintenance: input.maintenance } : {}),
    ...collected(lease.resumed, diagnostics),
    spend: doc.activity.spend,
    elapsedMs,
  });
});
