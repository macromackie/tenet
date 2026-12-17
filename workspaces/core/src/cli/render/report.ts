import { exampleRule } from "../../contracts/index.ts";
import { maintenance } from "./maintenance.ts";
import { reasons } from "./reasons.ts";
import type { CheckReport, ChecklistDoc } from "../../check/index.ts";
import { elapsed, counts, clean, fit } from "../renderer.ts";
import { finding } from "./findings.ts";
export function report({
  result: r,
  doc,
}: {
  result: CheckReport;
  doc?: ChecklistDoc | undefined;
}) {
  const sealed = doc?.run === r.run && doc.phase === "closed" ? doc : undefined;
  const lines = [
    r.scope + " · " + (r.baseSha ?? r.base) + " → " + r.head,
    ...r.advisories.map(clean),
  ];
  if (r.replayedFrom) lines.push("Verified replay of " + r.replayedFrom);
  for (const f of r.findings) lines.push("", finding(r.run, f, sealed));
  lines.push(...gapLines(r));
  reasons(r, lines);
  if (r.maintenance) {
    const shown = new Set(
      r.gaps.filter((g) => g.code.startsWith("macro_expansion/")).map((g) => g.reason),
    );
    const gaps = r.maintenance.gaps.filter((reason) => !shown.has(reason));
    lines.push(...maintenance({ ...r.maintenance, gaps }).map(clean));
  }
  lines.push("", r.counts.total + " rows   " + counts(r.rows));
  lines.push(
    [
      r.run,
      elapsed(r.elapsedMs),
      cost(r.spend),
      r.complete ? "complete" : "incomplete",
      "exit " + r.exit,
    ].join("   "),
  );
  return lines.join("\n").replace(/b3:([a-f0-9]{10})[a-f0-9]{54}/gu, "$1…") + "\n";
}

function cost({
  actualUsd,
  reservedUsd,
  uncertainUsd,
  uncertainTokens,
  usd,
}: CheckReport["spend"]) {
  if (actualUsd === undefined || reservedUsd === undefined)
    return "$" + usd.toFixed(2) + (uncertainTokens ? " (includes uncertain usage)" : "");
  const amounts = [
    "$" + actualUsd.toFixed(2) + " actual",
    "$" + reservedUsd.toFixed(2) + " reserved",
  ];
  if (uncertainTokens || uncertainUsd) amounts.push("$" + uncertainUsd.toFixed(2) + " uncertain");
  return amounts.join(" · ");
}

type Gap = CheckReport["gaps"][number];

function heading(key: string, labels: Set<string>) {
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

function gapLines(r: CheckReport) {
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
    const title = claims ? "Rust macro expansion" : heading(key, labels);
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
  return lines;
}
