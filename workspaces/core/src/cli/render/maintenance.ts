import type { MaintenanceReport } from "../../check/index.ts";
import type { Distribution, Pressure, ScopePreview, TestTrends } from "../../contracts/index.ts";

function load(label: string, { median, p95, max }: Distribution) {
  return (
    label + "  median " + (median ?? "—") + " · p95 " + (p95 ?? "—") + " · max " + (max ?? "—")
  );
}
export function pressure(p?: Pressure) {
  if (!p) return [];
  const lines = [
    "",
    "Policy scope",
    load("Contracts/file", p.contractsPerFile),
    load("Clauses/file", p.clausesPerFile),
    load("Words/file", p.wordsPerFile),
    "Uncovered files  " + p.uncovered,
    "Identical scopes  " + p.identicalScopes.length,
  ];
  for (const group of p.identicalScopes.slice(0, 3)) {
    const why = group.samePatterns ? "same patterns" : "same current membership";
    lines.push("  " + group.contracts.join(", ") + " · " + group.files + " files · " + why);
  }
  lines.push("Stale bindings  " + p.bindings.length);
  for (const b of p.bindings.slice(0, 3))
    lines.push("  " + b.contract + ":" + b.line + " · " + b.target + " · " + b.reason);
  return [...lines, ...p.gaps.slice(0, 2)];
}

export function scopeChange(preview: ScopePreview) {
  const lines = ["", "Scope change"];
  if (!preview.changes.length && !preview.gaps.length) lines.push("  No changes");
  for (const c of preview.changes.slice(0, 5)) {
    lines.push(
      `  ${c.contract}  +${c.widened} existing files · −${c.narrowed} existing files · ${c.addedFiles} added · ${c.removedFiles} removed`,
    );
    if (c.examples.length) lines.push("    Newly included  " + c.examples.join(", "));
    if (c.crossedWorkspaces.length)
      lines.push("    New workspaces  " + c.crossedWorkspaces.join(", "));
  }
  return [...lines, ...preview.gaps, ""];
}

function growth(value: number | null) {
  if (value === null) return "n/a";
  return (value > 0 ? "+" : "") + Number((value * 100).toFixed(1)) + "%";
}
export function trends(t?: TestTrends) {
  if (!t) return [];
  const lines = ["", "Test maintenance" + (t.partial ? " · partial history" : "")];
  for (const [label, trend] of [
    ["Proposed", t.current],
    ["Recent 20", t.recent],
    ["Trailing 100", t.trailing],
  ] as const) {
    if (!trend) continue;
    const window =
      trend.commits === 1 ? " (1 commit)" : trend.commits ? " (" + trend.commits + " commits)" : "";
    lines.push(
      `${label}${window}  tests ${growth(trend.test.growth)} · production ${growth(trend.production.growth)} · test files +${trend.filesAdded} / −${trend.filesRemoved}`,
    );
    if (trend.gaps.length) lines.push("  " + trend.gaps[0]);
  }
  if (t.warning) lines.push(t.warning);
  return [...lines, ...t.gaps.slice(0, 2)];
}

function comparison(t: NonNullable<MaintenanceReport["trend"]>) {
  const improved = t.matched.filter((p) => p.before === 0 && p.after === 1).length;
  const regressed = t.matched.filter((p) => p.before === 1 && p.after === 0).length;
  return `Since ${t.run}  ${t.matched.length} matched · ${improved} improved · ${regressed} regressed · ${t.entrants.length} new · ${t.departures.length} departed · ${t.unresolved.length} unresolved`;
}

function campaigns(m: MaintenanceReport) {
  const lines = ["", "Architecture campaigns · " + m.campaigns.length + " of " + m.candidateCount];
  for (const [index, c] of m.campaigns.entries()) {
    const signals = c.signals
      .slice(0, 3)
      .map((s) => s.metric + " " + s.value + (s.denominator ? "/" + s.denominator : ""));
    lines.push(
      `${index + 1}. ${c.subject} · ${c.kind}`,
      "   " + signals.join(" · "),
      "   " + c.recommendation,
    );
    if (c.cycle) lines.push("   Cycle  " + c.cycle.witness.join(" → "));
    if (c.counterevidence.length) lines.push("   Consider  " + c.counterevidence[0]);
    lines.push("   Completion  " + c.completion);
  }
  return lines;
}

export function maintenance(m: MaintenanceReport) {
  const lines = campaigns(m);
  const s = m.score;
  let range = "unassessed";
  if (s.basisPoints !== null) range = s.basisPoints / 100 + "%";
  else if (s.lowerBasisPoints !== null && s.upperBasisPoints !== null)
    range =
      (s.gaps === s.planned ? "unassessed · " : "") +
      "range " +
      s.lowerBasisPoints / 100 +
      "–" +
      s.upperBasisPoints / 100 +
      "%";
  lines.push(
    "",
    "Sampled maintainability rubric · " + range,
    `${s.decided}/${s.planned} decided · ${s.met} met · ${s.missed} missed · ${s.disputed} disputed · ${s.gaps} gaps`,
  );
  for (const r of m.results)
    if (r.value === 0) lines.push("  " + r.criterion + " · " + r.subject + " · " + r.reason);
  if (m.trend) lines.push(comparison(m.trend));
  if (m.trendAvailability?.reason)
    lines.push("Comparison unavailable · " + m.trendAvailability.reason.replaceAll("-", " "));
  return [...lines, ...m.gaps, ...trends(m.testTrends)];
}
