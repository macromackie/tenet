import type { Finding } from "../../evidence/index.ts";
import type { RenderInput } from "./preview.ts";

type Report = RenderInput["report"];

function indent(text: string) {
  return text.replaceAll("\n", "\n    ");
}

function count(n: number, name: string) {
  return n + " " + name + (n === 1 ? "" : "s");
}

function verdict({ manifest, report }: RenderInput) {
  const c = report.coverage;
  if (manifest.end !== "finished") return "Verification " + manifest.end;
  if (c.violated) return report.complete ? "Violations found" : "Violations found with gaps";
  if (!report.complete) return "Verification incomplete";
  return c.requested ? "Requested checks passed" : "No checks requested";
}

function diagnostics(findings: readonly Finding[]) {
  const groups = Map.groupBy(findings, (f) =>
    JSON.stringify([f.clause, f.expected, f.consequence]),
  );
  const lines: string[] = [];
  for (const group of groups.values()) {
    const [first] = group;
    if (!first) continue;
    lines.push("", first.clause + " · " + count(group.length, "finding"));
    lines.push("  Expected — " + indent(first.expected), "  Impact — " + indent(first.consequence));
    for (const [guidance, rows] of Map.groupBy(group, (f) => f.guidance)) {
      if (guidance !== first.expected) lines.push("  Guidance — " + indent(guidance));
      for (const f of rows) {
        const observed = f.message.includes(f.observed) ? "" : " · Observed — " + f.observed;
        lines.push(
          `  ${f.path}:${f.line}:${f.column}: ${f.severity}  ${indent(f.message + observed)}  ·  tenet ask ${f.ask}`,
        );
      }
    }
  }
  return lines;
}

function missing(report: Report) {
  if (report.schema !== "tenet.check/2") return [];
  const lines: string[] = [];
  const declared = new Map<string, Set<string>>();
  for (const cause of report.causes) {
    if (cause.kind !== "generated_input") continue;
    const match = /^(.*:\d+:\d+) needs (.+)\. Run the repository's generator/u.exec(cause.message);
    if (match?.[1] && match[2])
      declared.getOrInsertComputed(match[2], () => new Set()).add(match[1]);
    else lines.push(indent(cause.message));
  }
  for (const [path, locations] of declared) {
    lines.push("Missing generated input · " + path, "  Imported at " + [...locations].join(", "));
  }
  if (declared.size)
    lines.push("Run the repository's generator and rerun tenet check --all --mechanical.");
  return lines;
}

function causes(report: Report) {
  const lines: string[] = [];
  const described = new Set<string>();
  if (report.schema === "tenet.check/2") {
    for (const cause of report.causes) {
      described.add(cause.message);
      if (cause.kind === "generated_input") continue;
      const shared = cause.count > 1 ? " · " + count(cause.count, "obligation") : "";
      lines.push("  " + indent(cause.message) + shared);
    }
  }
  return { lines, described };
}

function gaps(report: Report) {
  const { lines, described } = causes(report);
  const affected = new Set<string>();
  for (const row of report.obligations) {
    if (!row.reason) continue;
    if (row.outcome === "excluded") continue;
    const label = row.outcome === "violated" ? "violated with gaps" : "unverified";
    affected.add(row.clause + " (" + row.subject + ") · " + label);
    for (const message of row.reason.split("\n")) {
      if (message && !described.has(message)) lines.push("  " + message);
      described.add(message);
    }
  }
  for (const item of affected) lines.push("  " + item);
  return [...warning(report), ...lines];
}

function warning(report: Report) {
  const lines = ["", "Warning — incomplete verification"];
  if (report.schema === "tenet.check/2" && report.completeness_reason)
    lines.push(report.completeness_reason);
  return lines;
}

export function checkLines(input: RenderInput) {
  const { report } = input;
  const { findings, coverage: c } = report;
  const lines = [
    [
      verdict(input),
      count(findings.length, "finding"),
      count(c.violated, "violated obligation"),
      c.unverified + " unverified",
    ].join(" · "),
  ];
  const causes = missing(report);
  if (causes.length) {
    lines.push(...causes);
    const tsc = findings.filter((f) => f.clause === "typescript@1#tsc").length;
    if (tsc) lines.push(count(tsc, "TypeScript diagnostic") + " may be related.");
  } else if (findings[0]) lines.push("Inspect the first finding with tenet ask " + findings[0].ask);
  else if (!report.complete) lines.push("Resolve the gaps below and rerun the check.");
  else if (!c.requested)
    lines.push("Use tenet check --all --mechanical to check the whole project.");
  if (!report.complete) lines.push(...gaps(report));
  lines.push(...diagnostics(findings));
  return lines;
}
