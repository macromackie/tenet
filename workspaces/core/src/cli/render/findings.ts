import type { CheckReport, Finding, ChecklistDoc } from "../../check/index.ts";
import { clean } from "../renderer.ts";
export function finding(run: string, f: Finding, doc?: ChecklistDoc) {
  const l = f.location;
  const handle = run + "/" + f.id;
  const lines = [
    (f.blocking ? "FAIL  " : "NOTE  ") + handle + " · " + f.status + " · " + f.observed,
    "      " + f.clauses.join(", "),
  ];
  if (l)
    lines.push(
      "      " + l.path + ":" + l.line + ":" + l.column + "–" + l.endLine + ":" + l.endColumn,
    );
  lines.push(
    "      " + f.consequence,
    "      Expected  " + f.expected,
    ...(f.guidance === f.expected ? [] : ["      " + f.guidance]),
    "      Evidence  " + evidence(f, doc),
    "      Ask       tenet ask " + handle,
  );
  return lines.map(clean).join("\n");
}

function evidence(f: Finding, doc?: ChecklistDoc) {
  const spans = f.evidence.map((id) => {
    const location = doc?.evidence.find((e) => e.id === id)?.location;
    return location ? location.path + ":" + location.line + "–" + location.endLine : id;
  });
  const workers = f.confirmedBy.map((id) => doc?.decisions.find((d) => d.id === id)?.worker ?? id);
  return [...new Set(spans)].join(" · ") + " · confirmed by " + workers.join(", ");
}

const status = { new: 0, unknown: 1, existing: 2 };

function importSite(f: Finding) {
  const at = f.location;
  const path = at ? `${at.path}:${at.line}:${at.column} ` : "";
  return `${path}(${f.id} · ${f.status})`;
}

function prerequisite(run: string, reason: string, group: Finding[]) {
  const [first] = group;
  if (!first) return [];
  const sites = group.slice(0, 3).map(importSite);
  if (group.length > sites.length)
    sites.push("+" + (group.length - sites.length) + " more in --json");
  const count = group.length + (group.length === 1 ? " import" : " imports");
  return [
    (first.blocking ? "FAIL  " : "GAP   ") + reason,
    "      tsc · TS2307 · " + count + " · " + sites.join(", "),
    "      " +
      [
        first.clauses.join(", "),
        "Evidence " + first.evidence.join(", "),
        "tenet ask " + run + "/" + first.id,
      ].join(" · "),
  ].map(clean);
}

export function groupFindings(r: CheckReport) {
  const ordered = r.findings.toSorted(
    (a, b) => Number(b.blocking) - Number(a.blocking) || status[a.status] - status[b.status],
  );
  const compiler = r.gaps.filter((g) => g.probe?.adapter === "tsc");
  const reasons = new Set(compiler.map((g) => g.reason));
  const groups = new Map<string, Finding[]>();
  const remaining = [];
  for (const f of ordered) {
    if (f.code === "TS2307" && reasons.has(f.guidance))
      groups.getOrInsertComputed(f.guidance, () => []).push(f);
    else remaining.push(f);
  }
  const lines: string[] = [];
  if (groups.size) {
    lines.push("", "TypeScript prerequisites · head");
    for (const [reason, group] of groups) lines.push(...prerequisite(r.run, reason, group));
    const receipts = new Set<string | undefined>(
      compiler.filter((g) => groups.has(g.reason)).map((g) => g.probe?.receipt),
    );
    const related = remaining.filter((f) => f.confirmedBy.some((id) => receipts.has(id)));
    if (related.length) {
      const label = related.length === 1 ? "diagnostic" : "diagnostics";
      lines.push(`Recheck after setup. ${related.length} other compiler ${label} may be affected.`);
    }
  }
  const gaps = r.gaps.filter((g) => {
    if (g.probe?.adapter === "tsc") return !groups.has(g.reason);
    return !g.reason.startsWith("tsc · ") || !groups.has(g.reason.slice("tsc · ".length));
  });
  return { lines, remaining, gaps };
}
