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
  if (r.maintenance) lines.push(...maintenance(r.maintenance).map(clean));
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

function gapLines(r: CheckReport) {
  const clauses = new Map(r.claims.map((c) => [c.id, c.clause]));
  const clause = (g: Gap) => g.claim && clauses.get(g.claim);
  const byAdapter = Map.groupBy(r.gaps, (g) => g.probe?.adapter);
  const groups = Map.groupBy(r.gaps, (g) => {
    if (g.code === "provider") return "provider";
    if (g.code === "probe" && (g.probe?.adapter ?? clause(g)) === exampleRule) return exampleRule;
    if (g.probe && (byAdapter.get(g.probe.adapter)?.length ?? 0) > 3) return g.probe.adapter;
    return JSON.stringify([g.code, g.reason, g.retry]);
  });
  const lines: string[] = [];
  for (const [key, gaps] of groups) {
    const first = gaps[0];
    if (!first) continue;
    const count = new Set(gaps.map((g) => g.claim).filter(Boolean)).size;
    const affected = count ? " · " + count + (count === 1 ? " claim" : " claims") : "";
    const reasons = new Set(gaps.map((g) => g.reason));
    const labels = new Set(gaps.map((g) => clause(g) || g.code));
    const title = heading(key, labels);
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
  }
  return lines;
}
