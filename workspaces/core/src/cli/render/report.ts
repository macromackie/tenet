import { maintenance } from "./maintenance.ts";
import { reasons } from "./reasons.ts";
import type { CheckReport, ChecklistDoc } from "../../check/index.ts";
import { elapsed, counts, clean } from "../renderer.ts";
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
  const cost =
    "$" + r.spend.usd.toFixed(2) + (r.spend.uncertainTokens ? " (includes uncertain usage)" : "");
  lines.push(
    [
      r.run,
      elapsed(r.elapsedMs),
      cost,
      r.complete ? "complete" : "incomplete",
      "exit " + r.exit,
    ].join("   "),
  );
  return lines.join("\n").replace(/b3:([a-f0-9]{10})[a-f0-9]{54}/gu, "$1…") + "\n";
}

function gapLines(r: CheckReport) {
  const claims = new Map(r.claims.map((c) => [c.id, c]));
  const contracts = new Set(r.rows.filter((row) => row.kind === "contract").map((row) => row.id));
  const groups = Map.groupBy(r.gaps, (g) => JSON.stringify([g.reason, g.retry]));
  const lines: string[] = [];
  for (const gaps of groups.values()) {
    const first = gaps[0];
    if (!first) continue;
    const rows = new Set(gaps.map((g) => g.claim && claims.get(g.claim)?.row));
    const onlyContracts = [...rows].every((row) => row && contracts.has(row));
    let label = (first.claim && claims.get(first.claim)?.clause) || first.code;
    if (gaps.length > 1) {
      if (onlyContracts) label = rows.size + (rows.size === 1 ? " contract" : " contracts");
      else label = gaps.length + " gaps";
    }
    const retry = first.code === "provider" ? "" : " " + first.retry;
    lines.push(clean("GAP   " + label + "   " + first.reason + retry));
  }
  return lines;
}
