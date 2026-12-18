import { hunks, type Digest } from "../snapshot/index.ts";
import type { Location } from "../tools/index.ts";
import type { VerificationCompleteness } from "./evidence.ts";
import { collected, type CheckDiagnostics } from "./diagnostics.ts";
import { Effect } from "effect";
import type { Project, ChecklistPlan } from "../contracts/index.ts";
import type { Lease } from "./history.ts";
import { CheckReport, type ChecklistDoc, type Counts } from "./types.ts";
import { decode, problem, failure } from "./errors.ts";
import { inventory } from "./coverage.ts";
import { result as recheckResult, type RecheckRequest } from "./recheck.ts";
import { outcome } from "./rollup.ts";
import { aggregateReportGaps } from "./macro-gap-sites.ts";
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
  recheck?: RecheckRequest | null;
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
  const debt = doc.findings.filter(
    (f) => f.cell.endsWith("/head") && f.status === "existing" && !f.blocking,
  ).length;
  if (debt)
    advisories.push(
      `${debt} inherited finding${debt === 1 ? "" : "s"}. Run tenet check --all for the full backlog.`,
    );
  if (stale)
    advisories.push("Checkout changed during this run. Results describe the frozen snapshot.");
  return advisories;
}
function details({ doc, end, stale, joins }: ReportInput) {
  const gaps = aggregateReportGaps(doc);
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
    verification: verification(input),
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
    ...(input.recheck ? { recheck: recheckResult({ request: input.recheck, doc }) } : {}),
    ...(input.maintenance ? { maintenance: input.maintenance } : {}),
    ...collected(lease.resumed, diagnostics),
    spend: doc.activity.spend,
    elapsedMs,
  });
});

function verified({
  c,
  binding,
  receipts,
}: {
  c: ChecklistDoc["claims"][number] | undefined;
  binding: string;
  receipts: Map<Digest, Digest>;
}) {
  if (!c?.complete || !c.settled || c.gaps.length) return false;
  if (c.state === "unaffected") return true;
  if (binding === "semantic") return c.evidence.length > 0;
  return (
    c.required.length > 0 &&
    c.required.every((k) => {
      const digest = receipts.get(k);
      return digest && c.receipts.includes(digest);
    })
  );
}
export function verification({
  plan,
  doc,
  end,
  stale,
}: Pick<ReportInput, "plan" | "doc" | "end" | "stale">): VerificationCompleteness {
  const expected = plan.claims.map(({ id, binding }) => ({ id, binding: binding.kind }));
  const claims = new Map(doc.claims.map((c) => [c.id, c]));
  const receipts = new Map(doc.settledProbes.map((p) => [p.target, p.object]));
  const valid = !!expected.length && !stale && end === "finished" && !plan.gaps.length;
  const semantic = new Set(["provider", "turn_limit", "abandoned"]);
  let deterministicComplete =
    valid &&
    doc.gaps.every((g) => semantic.has(g.code)) &&
    doc.activity.targets.every((id) => receipts.has(id));
  let semanticComplete = valid && !doc.gaps.length;
  for (const { id, binding } of expected) {
    const c = claims.get(id);
    if (verified({ c, binding, receipts })) continue;
    if (binding === "semantic") semanticComplete = false;
    else deterministicComplete = false;
  }
  return { schema: "tenet.verification/1", expected, deterministicComplete, semanticComplete };
}

function firstAdded({ lines, location }: { lines: readonly number[]; location: Location }) {
  let start = 0,
    end = lines.length;
  while (start < end) {
    const mid = Math.floor((start + end) / 2);
    if ((lines[mid] ?? Infinity) < location.line) start = mid + 1;
    else end = mid;
  }
  const line = lines[start];
  return line && line <= location.endLine ? line : undefined;
}
export const withAddedLines = Effect.fnUntraced(function* ({
  project,
  doc,
}: Pick<ReportInput, "project" | "doc">) {
  const { base, head, changes } = project.revision;
  const wanted = new Set(
    doc.findings.filter((f) => f.cell.endsWith("/head")).map((f) => f.location?.path),
  );
  const index = new Map<string, number[]>();
  for (const change of changes) {
    const after = change.after;
    if (!after?.entry || after.lane !== "ordinary" || !wanted.has(after.path)) continue;
    const page = yield* hunks(
      change,
      (hash) => (hash === after.entry?.hash ? head.bytes(hash) : base.bytes(hash)),
      { added: true },
    ).pipe(Effect.mapError(failure));
    if (page.kind !== "text" || page.gaps.length) continue;
    index.set(
      after.path,
      page.lines.flatMap((l) => l.new ?? []),
    );
  }
  const findings = doc.findings.map((f) => {
    const { location: l, addedLine: previous, ...rest } = f;
    void previous;
    const line =
      l && f.cell.endsWith("/head") && firstAdded({ lines: index.get(l.path) ?? [], location: l });
    return line ? { ...f, addedLine: line } : { ...rest, location: l };
  });
  return { ...doc, findings };
});
