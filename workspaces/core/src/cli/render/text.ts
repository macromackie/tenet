import { roadmapLines, type RenderInput } from "./preview.ts";
import type { AskResult } from "../../review/index.ts";
import type { Finding } from "../../evidence/index.ts";
import type { Placement, Summary, Status } from "../../guide/index.ts";
import { syncNotes, type SyncPlan } from "../../packs/index.ts";

function diagnostic(f: Finding) {
  const lines = [`${f.path}:${f.line}:${f.column}: ${f.severity} [${f.clause}] ${f.message}`];
  if (f.observed !== f.message) lines.push("  Observed: " + f.observed);
  lines.push("  Expected: " + f.expected, "  Impact: " + f.consequence);
  if (f.guidance !== f.expected) lines.push("  Guidance: " + f.guidance);
  lines.push("  Evidence: tenet ask " + f.ask, "");
  return lines.join("\n");
}

function preview({ report, roadmap }: RenderInput) {
  const steps = roadmap
    ? roadmapLines(roadmap.steps)
    : report.findings.map((finding) => finding.message);
  const total = roadmap?.steps.length ?? steps.length;
  const count = total === 1 ? "1 step" : total + " steps";
  return [
    "Architecture preview",
    count + ", ordered by dependency within each priority",
    "",
    ...steps,
    ...gapSummary(report, roadmap),
    "",
    "No files changed. Run the preview again after each step.",
    "",
  ].join("\n");
}

function scanGaps(report: RenderInput["report"]) {
  const gaps = new Set<string>();
  let scans = 0;
  let shared = false;
  for (const row of report.obligations) {
    if (!row.reason || row.outcome === "excluded") continue;
    scans++;
    for (const gap of new Set(row.reason.split("\n"))) {
      if (gaps.has(gap)) shared = true;
      gaps.add(gap);
    }
  }
  return { scans, gaps, shared };
}

function gapSummary(report: RenderInput["report"], roadmap: RenderInput["roadmap"]) {
  const { scans, gaps, shared } = scanGaps(report);
  const summary = shared
    ? [
        `Unverified — ${scans} scans sharing ${gaps.size} underlying ${gaps.size === 1 ? "gap" : "gaps"}`,
      ]
    : [];
  for (const gap of roadmap?.gaps ?? []) gaps.add(gap);
  const lines = [...gaps].slice(0, 5).map((gap) => "Unverified — " + gap);
  if (lines.length < gaps.size) lines.push(`See --json for ${gaps.size - lines.length} more gaps.`);
  return [...summary, ...lines];
}

function details(report: RenderInput["report"], lines: string[]) {
  for (const row of report.obligations)
    if (row.outcome === "excluded")
      lines.push("Excluded " + row.subject + " [" + row.clause + "] " + row.reason);
  if (report.schema === "tenet.check/2") {
    for (const advisory of report.advisories.slice(0, 12))
      lines.push(advisory.kind + " " + advisory.subject + " — " + advisory.message);
    if (report.advisories.length > 12) lines.push("See --json for all advisories.");
  }
}

function incomplete({ report, manifest }: RenderInput, lines: string[]) {
  const reason = manifest.end === "finished" ? "" : ` (${manifest.end})`;
  lines.push(`Warning: incomplete verification${reason}.`);
  if (report.schema === "tenet.check/2" && report.completeness_reason)
    lines.push(report.completeness_reason + ".");
  for (const row of report.obligations) {
    if (row.outcome === "excluded" || !row.reason) continue;
    const label = row.outcome === "violated" ? "remaining gap" : "unverified";
    lines.push(`  ${row.subject} [${row.clause}] ${label}: ${row.reason}`);
  }
}

export function text(sealed: RenderInput): string {
  const { report, manifest } = sealed;
  if (report.mode === "reshape") return preview(sealed);
  const { run, coverage: c, findings, complete } = report;
  const lines = findings.map(diagnostic);
  if (!complete) incomplete(sealed, lines);
  details(report, lines);
  if (manifest.inventory.emptyReason) lines.push(manifest.inventory.emptyReason);
  lines.push(
    `${run}  ${c.requested} requested, ${c.holds} passed, ${c.violated} violated, ${c.unverified} unverified, ${c.excluded} excluded, ${c.reused} reused`,
  );
  return lines.join("\n") + "\n";
}

function adoptionLines(preview: SyncPlan["adoption"]) {
  if (!preview) return [];
  const lines = [preview.count + " oversized subjects, " + preview.excess_lines + " excess lines."];
  if (preview.proposed_seed) lines.push("Proposed ceiling seed " + preview.proposed_seed);
  if (preview.gaps.length) lines.push("Unmeasured files: " + preview.gaps.join(", "));
  return [...lines, "Review the measurements with --json before recording a ceiling_ratchet."];
}
function migrationLines(legacy: SyncPlan["legacy"]) {
  if (!legacy) return [];
  const { count, locks, packCovered, localProduct, obsolete } = legacy;
  return [
    count +
      " legacy Tenet 0.x " +
      (count === 1 ? "contract" : "contracts") +
      " · " +
      locks.length +
      (locks.length === 1 ? " lock file" : " lock files"),
    packCovered + " pack-covered · " + localProduct + " local product · " + obsolete + " obsolete",
  ];
}

function healthLines(health: Summary["health"], lines: string[]) {
  if (!health) return;
  for (const name of health.empty_scopes) lines.push("Empty scope: " + name);
  for (const { language, status, standalone } of health.languages) {
    if (status === "unsupported") lines.push("Unsupported language: " + language);
    if (standalone.length) lines.push(language + " standalone files: " + standalone.length);
  }
  if (health.legacy_config) lines.push("Legacy configuration: " + health.legacy_config.join(", "));
}

type Repository = Summary & { last_overlay_run?: { run: string; next_action: string } };
function summary({
  packs,
  contracts,
  last_run: last,
  last_overlay_run,
  next_action,
  legacy,
  health,
}: Repository) {
  const lines = [
    `Repository  ·  ${contracts} active contracts`,
    "Packs: " + (packs.join(", ") || "none"),
  ];
  healthLines(health, lines);
  if (last) {
    const state = last.complete ? "complete" : "incomplete";
    lines.push(
      `Last run ${last.run} (${state})  ${last.requested} requested, ${last.violated} violated, ${last.unverified} unverified`,
    );
  }
  if (last_overlay_run && last)
    lines.push("Last overlay run " + last_overlay_run.run + ". " + last_overlay_run.next_action);
  return [...lines, ...migrationLines(legacy), next_action];
}

function conforms(value: boolean | null) {
  if (value === null) return "unknown";
  return value ? "conforms" : "does not conform";
}

function requirements(clauses: readonly string[]) {
  if (clauses.length <= 4) return clauses.join(", ") || "none";
  const counts = new Map<string, number>();
  for (const clause of clauses) {
    const owner = clause.split("#", 1)[0] ?? clause;
    counts.set(owner, (counts.get(owner) ?? 0) + 1);
  }
  const groups = [...counts].map(([owner, count]) => `${owner} (${count})`);
  return groups.join(", ") + " · use --json for all clauses";
}

function placement(guide: Placement, mode: string) {
  const lines = [
    `${guide.path} (${mode})`,
    "Owner: " + (guide.owner ?? "unknown"),
    "Name: " +
      conforms(guide.name_conforms) +
      "  ·  Placement: " +
      conforms(guide.placement_conforms),
    "Example: " + (guide.example ?? "none verified"),
    "Allowed dependencies: " + (guide.allowed_dependencies.join(", ") || "none identified"),
    "Hazards: " + (guide.hazards.join(", ") || "none identified"),
  ];
  if (guide.generated) lines.splice(1, 0, "Generated file. Edit its source and regenerate it.");
  const edits = guide.edit_footprint;
  if (edits.length) lines.push("Expected edits", ...edits.slice(0, 8).map((path) => "  " + path));
  if (edits.length > 8) lines.push(`  … and ${edits.length - 8} more in --json`);
  if (guide.effects.length) lines.push("Effects: " + guide.effects.join(", "));
  const checks = guide.verification.filter((value) => !guide.requirements.includes(value));
  if (checks.length) lines.push("Verification: " + checks.join(", "));
  lines.push("Requirements: " + requirements(guide.requirements));
  return lines;
}

function describe(result: Status | SyncPlan) {
  if ("selected" in result) {
    return [
      "Packs: " + result.selected.map((s) => s.id).join(", "),
      ...migrationLines(result.legacy),
      ...syncNotes(result),
      ...adoptionLines(result.adoption),
      ...(result.legacy
        ? ["Review migration proposals with --json. Local contracts stay unchanged."]
        : []),
      ...(result.unsupported ?? []).map((language) => "Unsupported language: " + language),
      ...result.conflicts.map((issue) => "Conflict: " + issue),
    ];
  }
  return result.mode === "repository"
    ? summary(result.repository)
    : placement(result.guide, result.mode);
}

export function present(result: Status | SyncPlan, format: "text" | "json"): string {
  if (format === "json") return JSON.stringify(result) + "\n";
  return describe(result).join("\n") + "\n";
}

export function followUpCost(usd: number) {
  return "Follow-up cost $" + usd + "\n";
}

export function answerText(result: AskResult, question: string | null) {
  const prompt = question ? question + "\n\n" : "";
  const cost = result.costUsd > 0 ? followUpCost(result.costUsd) : "";
  return prompt + result.text + "\n" + cost;
}
