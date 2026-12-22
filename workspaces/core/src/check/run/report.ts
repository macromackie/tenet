import { hunks } from "../../snapshot/index.ts";
import type { Location } from "../../tools/index.ts";
import { collected, type CheckDiagnostics } from "../checklist/diagnostics.ts";
import { Effect } from "effect";
import type { Project, ChecklistPlan } from "../../contracts/index.ts";
import type { Lease } from "../history/sealed-run.ts";
import { CheckReport } from "../history/report-schemas.ts";
import type { ChecklistDoc } from "../checklist/checklist-document.ts";
import type { Gap } from "../evidence/evidence-records.ts";
import { decode, problem, failure } from "../evidence/check-errors.ts";
import { result as recheckResult } from "./recheck-result.ts";
import type { RecheckRequest } from "./reply-target.ts";
import { aggregateReportGaps } from "../checklist/macro-gap-sites.ts";
import {
  type End,
  verification,
  exitCode,
  consistent,
  totals,
} from "../history/report-invariants.ts";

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
  let debt = 0;
  for (const f of doc.findings)
    if (f.status === "existing" && !f.blocking && f.cell.endsWith("/head")) debt++;
  if (debt)
    advisories.push(
      `${debt} inherited finding${debt === 1 ? "" : "s"}. Run tenet check --all for the full backlog.`,
    );
  if (stale)
    advisories.push("Checkout changed during this run. Results describe the frozen snapshot.");
  return advisories;
}
// Many claims can report the same long reason. Compare those strings directly and
// leave site grouping and gaps with additional fields to the full projection.
function reportGaps(doc: ChecklistDoc) {
  const gaps: Gap[] = [];
  const reasons = new Map<string, Map<string, Map<string, Set<Gap["claim"]>>>>();
  function add(gap: Gap) {
    if (
      gap.code.startsWith("macro_expansion/") ||
      Object.keys(gap).join(",") !== "claim,code,reason,retry"
    )
      return false;
    const codes = reasons.getOrInsertComputed(gap.reason, () => new Map());
    const retries = codes.getOrInsertComputed(gap.code, () => new Map());
    const claims = retries.getOrInsertComputed(gap.retry, () => new Set());
    if (!claims.has(gap.claim)) {
      claims.add(gap.claim);
      gaps.push(gap);
    }
    return true;
  }
  for (const g of doc.gaps) if (!add(g)) return aggregateReportGaps(doc);
  for (const c of doc.claims) for (const g of c.gaps) if (!add(g)) return aggregateReportGaps(doc);
  return gaps;
}
function details({ doc, end, stale, joins }: ReportInput) {
  const gaps = reportGaps(doc);
  const advisories = notices(doc, stale);
  const complete =
    end === "finished" && !gaps.length && !!doc.rows.length && doc.rows.every((r) => r.complete);
  const counts = totals(doc);
  let hits = 0;
  const receipts = doc.settledProbes.map((p) => {
    if (p.hit) hits++;
    return p.object;
  });
  const probes = {
    targets: doc.activity.targets,
    receipts,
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
function wantedPaths(doc: ChecklistDoc) {
  const wanted = new Set<string>();
  for (const f of doc.findings)
    if (f.location && f.cell.endsWith("/head")) wanted.add(f.location.path);
  return wanted;
}
export const withAddedLines = Effect.fnUntraced(function* ({
  project,
  doc,
}: Pick<ReportInput, "project" | "doc">) {
  const { base, head, changes } = project.revision;
  if (!doc.findings.length) return doc;
  const wanted = wantedPaths(doc);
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
      page.lines.flatMap((line) => line.new ?? []),
    );
  }
  const findings = doc.findings.map((f) => {
    const location = f.location;
    const lines = location && index.get(location.path);
    const line = lines && f.cell.endsWith("/head") && firstAdded({ lines, location });
    if (line) return { ...f, addedLine: line };
    const { addedLine, location: original, ...rest } = f;
    void addedLine;
    return { ...rest, location: original };
  });
  return { ...doc, findings };
});
