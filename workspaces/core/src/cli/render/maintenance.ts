import type { CheckReport, StatusReport, SyncReport } from "../../check/index.ts";

type MaintenanceReport = NonNullable<CheckReport["maintenance"]>;
type Pressure = SyncReport["health"]["pressure"];
type TestTrends = NonNullable<StatusReport["testTrends"]>;

function load(label: string, { median, p95, max }: Pressure["contractsPerFile"]) {
  return (
    label + "  median " + (median ?? "—") + " · p95 " + (p95 ?? "—") + " · max " + (max ?? "—")
  );
}
export function weight(file: NonNullable<Pressure["heaviestFiles"]>[number]) {
  const top = file.contributors.map((c) => c.contract + " (" + c.documentWords + ")").join(", ");
  return [
    `Policy weight  ${quantity(file.words, "word")} · ${quantity(file.contracts, "contract")} · ${quantity(file.clauses, "clause")}`,
    top,
  ].filter(Boolean);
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
    "Matching scopes  " + p.identicalScopes.length,
  ];
  lines.push(...exposure(p), ...overlap(p), ...heaviest(p));
  lines.push("Stale bindings  " + p.bindings.length);
  for (const b of p.bindings.slice(0, 3))
    lines.push("  " + b.contract + ":" + b.line + " · " + b.target + " · " + b.reason);
  return [...lines, ...p.gaps.slice(0, 2)];
}

function quantity(count: number, unit: string) {
  return count + " " + unit + (count === 1 ? "" : "s");
}
function exposure(p: Pressure) {
  const lines: string[] = [];
  if (p.contributors?.length) lines.push("Policy weight by production exposure");
  for (const c of p.contributors?.slice(0, 3) ?? []) {
    lines.push(
      `  ${c.contract} · ${c.owner} · ${quantity(c.documentWords, "word")} × ${quantity(c.productionFiles, "file")} = ${c.productionExposure} · ${(100 * c.exposureShare).toFixed(1)}%`,
    );
  }
  return lines;
}
function overlap(p: Pressure) {
  const lines: string[] = [];
  if (p.identicalScopes.length) lines.push("Policy overlap by production exposure");
  for (const g of p.identicalScopes.slice(0, 3)) {
    const why = g.samePatterns ? "identical patterns" : "same current membership";
    const more = g.contracts.length > 2 ? " +" + (g.contracts.length - 2) : "";
    lines.push(
      `  ${g.contracts.length} contracts · ${quantity(g.files, "file")} · ${why} · ${g.productionExposure ?? "—"} production word exposure`,
      "    " + g.contracts.slice(0, 2).join(", ") + more,
    );
    if (g.duplicateClauses?.length)
      lines.push(
        "    Duplicate text and bindings  " + g.duplicateClauses[0]?.slice(0, 2).join(", "),
      );
  }
  if (p.identicalScopes.length) lines.push("Preview scope changes with tenet sync --dry-run.");
  return lines;
}
function heaviest(p: Pressure) {
  const lines: string[] = [];
  if (p.heaviestFiles?.length) lines.push("Heaviest production files");
  for (const file of p.heaviestFiles ?? [])
    lines.push(
      "  " + file.path + " · " + (file.owner ?? "unassigned"),
      ...weight(file).map((s) => "    " + s),
    );
  return lines;
}

export function scopeChange(preview: SyncReport["scopePreview"]) {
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
  if (t.warning) lines.push(t.warning, ...breakdown(t));
  return [...lines, ...t.gaps.slice(0, 2)];
}

function breakdown(t: TestTrends) {
  const d = t.drilldown;
  const window = d && t[d.window];
  if (!d || !window) return [];
  const { test, fixture, snapshot } = window;
  const adds = test.added + fixture.added + snapshot.added;
  const share = (lines: number) => (adds ? ((100 * lines) / adds).toFixed(1) + "%" : "n/a");
  const lines = [
    `  Tests · ${test.added - test.deleted} net edits · +${test.transfersIn ?? 0} / −${test.transfersOut ?? 0} transferred · ${test.net} net lines`,
    `  Added lines · fixtures ${share(fixture.added)} · snapshots ${share(snapshot.added)}`,
  ];
  for (const s of d.suites) {
    const c = s.test;
    lines.push(
      `  ${s.suite} · ${s.owner ?? "unassigned"} · +${c.added} / −${c.deleted} test lines · +${c.transfersIn} / −${c.transfersOut} transferred`,
      `    ${s.filesAdded} new · ${s.filesRemoved} retired · ${s.filesRenamed} renamed · fixtures +${s.fixture.added} / −${s.fixture.deleted} · snapshots +${s.snapshot.added} / −${s.snapshot.deleted}`,
      "    " + s.paths.join(", "),
    );
  }
  return lines;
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

export function summary({
  run,
  score,
  unavailable,
  unattempted,
  reason,
  trendAvailability,
}: NonNullable<StatusReport["rubric"]>) {
  const lines = [
    `Maintainability rubric · ${run}`,
    `  ${score.decided}/${score.planned} decided · ${unavailable} unavailable · ${unattempted} tasks unattempted`,
  ];
  if (reason) lines.push("  " + reason.replaceAll("-", " "));
  if (trendAvailability.reason)
    lines.push("  Comparison unavailable · " + trendAvailability.reason.replaceAll("-", " "));
  lines.push("  Inspect with tenet ask " + run + " --json");
  return lines;
}
function interval(s: MaintenanceReport["score"]) {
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
  return range;
}
export function maintenance(m: MaintenanceReport) {
  const lines = campaigns(m);
  const s = m.score;
  const range = interval(s);
  lines.push(
    "",
    "Sampled maintainability rubric · " + range,
    `${s.decided}/${s.planned} decided · ${s.met} met · ${s.missed} missed · ${s.disputed} disputed · ${s.gaps} gaps`,
  );
  for (const r of m.results)
    if (r.value === 0 && r.criterion !== "policy-relevance")
      lines.push("  " + r.criterion + " · " + r.subject + " · " + r.reason);
  const policy = m.results.find((r) => r.criterion === "policy-relevance");
  if (policy) lines.push("Policy quality · " + policy.subject + " · " + policy.reason);
  if (m.trend) lines.push(comparison(m.trend));
  if (m.trendAvailability?.reason)
    lines.push("Comparison unavailable · " + m.trendAvailability.reason.replaceAll("-", " "));
  return [...lines, ...m.gaps, ...trends(m.testTrends)];
}
