import { exampleRule } from "../../contracts/index.ts";
import { maintenance } from "./maintenance.ts";
import { reasons } from "./reasons.ts";
import type { CheckReport, ChecklistDoc } from "../../check/index.ts";
import { counts, clean, fit } from "../renderer.ts";
import { finding, groupFindings } from "./findings.ts";
import { exhaustion, health, totals, usage } from "./summary.ts";
export function heading(r: CheckReport) {
  if (r.exit === 1) return r.scope === "all" ? "Violations found" : "Changes requested";
  if (r.exit !== 0) return "Verification incomplete";
  return r.scope === "all" ? "Audit passed" : "No new violations";
}

export function inherited({ r, f }: { r: CheckReport; f: CheckReport["findings"][number] }) {
  return r.scope === "changed" && f.status === "existing" && !f.blocking;
}
const debtNotice = /^\d+ inherited findings?\b/u;

function comparison(r: CheckReport) {
  const base = r.baseSha?.slice(0, 10) ?? r.base.slice(3, 13);
  const head = r.head.slice(3, 13) + "…";
  const scope = r.scope === "all" ? "Audit" : "Changes";
  return scope + " · " + base + " → " + head + " · " + (r.complete ? "complete" : "incomplete");
}

export function overview(r: CheckReport, format: "github" | "text" = "github") {
  const lines = [comparison(r)];
  let notices = r.advisories;
  if (format === "text") {
    notices = notices.filter((line) => !debtNotice.test(line));
    if (r.findings.some((f) => inherited({ r, f }))) lines.push("Full backlog · tenet check --all");
  } else if (!notices.some((line) => debtNotice.test(line))) {
    const debt = r.findings.filter(
      (f) => f.status === "existing" && !f.blocking && f.cell.endsWith("/head"),
    ).length;
    if (debt) lines.push(debt + " inherited findings · tenet check --all");
  }
  if (r.stale && !r.advisories.some((a) => a.includes("Checkout changed")))
    lines.push("Checkout changed during this run.");
  return [...lines, ...notices.map(clean)];
}
export function report({
  result: r,
  doc,
}: {
  result: CheckReport;
  doc?: ChecklistDoc | undefined;
}) {
  const sealed = doc?.run === r.run && doc.phase === "closed" ? doc : undefined;
  const lines = [
    "Tenet · " + heading(r) + " · " + r.run,
    ...totals(r),
    ...overview(r, "text"),
    ...usage(r),
    ...health(r),
    ...exhaustion(r),
  ];
  lines.push(...summary(r));
  if (r.replayedFrom) lines.push("Verified replay of " + r.replayedFrom);
  const grouped = groupFindings(r);
  lines.push(...grouped.lines);
  const visible = grouped.remaining.filter((f) => !inherited({ r, f }));
  const limit = r.scope === "all" ? visible.length : 12;
  for (const f of visible.slice(0, limit)) lines.push("", finding(r.run, f, sealed));
  if (visible.length > limit)
    lines.push("", visible.length - limit + " more findings · tenet ask " + r.run);
  lines.push(...gapLines({ ...r, gaps: grouped.gaps }));
  reasons(r, lines);
  if (r.maintenance) {
    const shown = new Set(
      r.gaps.filter((g) => g.code.startsWith("macro_expansion/")).map((g) => g.reason),
    );
    const gaps = r.maintenance.gaps.filter((reason) => !shown.has(reason));
    lines.push(...maintenance({ ...r.maintenance, gaps }).map(clean));
  }
  lines.push("", r.counts.total + " rows   " + counts(r.rows));
  lines.push(r.run + "   exit " + r.exit);
  return lines.join("\n").replace(/b3:([a-f0-9]{10})[a-f0-9]{54}/gu, "$1…") + "\n";
}

type Gap = CheckReport["gaps"][number];

function gapTitle({ key, labels }: { key: string; labels: Set<string> }) {
  if (key === "provider") return "Provider unavailable";
  if (key === exampleRule) return "Canonical examples unverified";
  return [...labels].slice(0, 3).join(", ");
}

function siteClaims(r: CheckReport) {
  const sites = new Map<string, Set<string>>();
  for (const claim of r.claims) {
    for (const gap of claim.gaps)
      if (gap.code.startsWith("macro_expansion/"))
        sites.getOrInsertComputed(gap.code, () => new Set()).add(claim.id);
  }
  return sites;
}

function claimCount(claims: Set<string> | undefined, gaps: Gap[]) {
  const count = claims?.size ?? new Set(gaps.map((g) => g.claim).filter(Boolean)).size;
  return count ? " · " + count + (count === 1 ? " claim" : " claims") : "";
}

export function gapLines(r: CheckReport) {
  const sites = siteClaims(r);
  const rows = new Map<string, string>(r.claims.map((c) => [c.id, c.row]));
  const clauses = new Map(r.claims.map((c) => [c.id, c.clause]));
  const clause = (g: Gap) => g.claim && clauses.get(g.claim);
  const byAdapter = Map.groupBy(r.gaps, (g) => g.probe?.adapter);
  const frequent = (adapter: string) => (byAdapter.get(adapter)?.length ?? 0) > 3;
  const groups = Map.groupBy(r.gaps, (g) => {
    if (g.code.startsWith("macro_expansion/")) return g.code;
    if (g.code === "provider") return "provider";
    if (g.code === "probe" && (g.probe?.adapter ?? clause(g)) === exampleRule) return exampleRule;
    if (g.probe && frequent(g.probe.adapter)) return g.probe.adapter;
    return JSON.stringify([g.code, g.reason, g.retry]);
  });
  const lines: string[] = [];
  for (const [key, gaps] of groups) {
    const first = gaps[0];
    if (!first) continue;
    const claims = sites.get(key);
    const affected = claimCount(claims, gaps);
    const reasons = new Set(gaps.map((g) => g.reason));
    const labels = new Set(
      claims ? [...claims].map((id) => rows.get(id) ?? "") : gaps.map((g) => clause(g) || g.code),
    );
    const title = claims ? "Rust macro expansion" : gapTitle({ key, labels });
    const retry = key === "provider" ? "" : " " + first.retry;
    if (reasons.size === 1) {
      lines.push(
        "GAP   " + fit(title, 100) + affected + "   " + fit(first.reason, 200) + clean(retry),
      );
    } else {
      lines.push("GAP   " + fit(title, 100) + affected + " · " + reasons.size + " reasons");
      for (const reason of [...reasons].slice(0, 3)) lines.push("  " + fit(reason, 200));
      lines.push("  See --json for all occurrences." + clean(retry));
    }
    if (claims) lines.push("  Affected rows · " + [...labels].map(clean).join(", "));
  }
  lines.push(...targets(r));
  return lines;
}

function summary(r: CheckReport) {
  const lines: string[] = [];
  if (r.recheck) {
    const x = r.recheck;
    lines.push(
      "",
      "Recheck " + x.target + " · " + x.disposition + " · " + x.previousState + " → " + x.state,
      clean(x.reason),
    );
    for (const item of x.counterEvidence)
      lines.push("  " + item.ref + " · " + clean(item.path) + ":" + item.line);
    if (x.nextTarget) lines.push("  tenet check " + x.nextTarget + ' "reason"');
  }
  return lines;
}

function targets(r: CheckReport) {
  const lines: string[] = [];
  for (const c of r.claims)
    if (
      c.state === "inconclusive" &&
      c.handle &&
      !r.recheck?.escalated &&
      r.recheck?.nextTarget !== r.run + "/" + c.handle
    )
      lines.push("  " + clean(c.clause) + " · tenet check " + r.run + "/" + c.handle + ' "reason"');
  return lines;
}
