import type { StatusReport, AskReport, SyncReport } from "../../check/index.ts";
import { missingExample } from "../../contracts/index.ts";
import { rebindWarnings } from "../sync.ts";
import { pressure, scopeChange, summary, trends, weight } from "./maintenance.ts";
import { clean } from "../renderer.ts";
function status(r: StatusReport, generated: ReadonlySet<string>) {
  if (r.guide) return guide(r.guide, generated);
  const advice = [...pressure(r.health.pressure), ...trends(r.testTrends)];
  if (r.rubric) advice.push("", ...summary(r.rubric));
  const lines = [
    "Tenet · " + (r.latest ? r.latest + (r.fresh ? " current" : " stale") : "no recorded check"),
    "Standards  " + (r.standards.join(", ") || "none"),
    "Contracts  " + r.health.scopes.length,
  ];
  for (const path of r.health.empty_scopes) lines.push("Empty scope  " + path);
  for (const miss of r.health.unmatched_includes) lines.push("Unmatched  " + miss.glob);
  for (const language of r.health.languages) lines.push(language.language + "  " + language.status);
  return [...lines, ...advice, "", ...r.next];
}
type Guide = NonNullable<StatusReport["guide"]>;

function name(g: Guide) {
  if (g.nameConforms === null) return ["Name  Not applicable"];
  const policy = g.recommendations.find((r) => r.topic === "filename")?.rule ?? "guidance";
  const result = g.nameConforms ? "Valid" : "Invalid";
  const suggestion = g.suggestedName ? " · use " + g.suggestedName : "";
  const lines = ["Name  " + result + suggestion + " · " + policy];
  if (g.filenameRoles)
    lines.push(
      "Adopted filename suffixes  " + g.filenameRoles.map((role) => "." + role).join(", "),
    );
  if (g.nameReason) lines.push("Reason  " + g.nameReason);
  return lines;
}

function nearby({ styles, dominant, samples }: Guide["conventions"][number]) {
  if (dominant) return styles[0]?.count + "/" + samples + " " + dominant;
  return "Mixed · " + styles.map(({ style, count }) => count + " " + style).join(", ");
}

function example(g: Guide) {
  if (g.example) {
    const role = g.exampleMatch === "role" ? g.exampleRole?.role : "structural match";
    return g.example + " · verified " + (role ?? "example");
  }
  const first = g.exampleWithheld[0];
  if (!first) return "No verified canonical example";
  return "Withheld · " + first.path + " (" + first.reasons[0] + ")";
}

function guidance(g: Guide) {
  const lines = [];
  if (g.adopted.length) lines.push("", "Adopted");
  for (const r of g.recommendations) lines.push("  " + r.guidance + " · " + r.rule);
  const others = g.adopted.filter((rule) => !g.recommendations.some((r) => r.rule === rule.clause));
  const dispatch = others.find((r) => r.clause === "universal@3#stable-failure-dispatch");
  if (dispatch) lines.push("  " + dispatch.text + " · " + dispatch.clause + " (repository check)");
  const remaining = others.filter((r) => r !== dispatch && !r.binding);
  group(
    lines,
    "File checks",
    remaining.filter((r) => ["file", "symbol"].includes(r.domain)).map((r) => r.clause),
  );
  group(
    lines,
    "Repository and package checks",
    remaining.filter((r) => !["file", "symbol"].includes(r.domain)).map((r) => r.clause),
  );
  group(
    lines,
    "Semantic review pending",
    others.filter((r) => r.binding).map((r) => r.clause),
  );
  if (g.conventions.length || g.recommendations.some((r) => r.eligible))
    lines.push("", "Observed nearby");
  for (const c of g.conventions) lines.push("  " + c.topic + " · " + nearby(c));
  for (const r of g.recommendations)
    if (r.eligible)
      lines.push("  " + r.conflicting + "/" + r.eligible + " conflict with " + r.rule);
  return lines;
}

function guide(g: Guide, generated: ReadonlySet<string>) {
  const lines = [
    g.path + (g.hypothetical ? " (planned)" : ""),
    "Owner  " +
      (g.owner ?? "unassigned") +
      " · " +
      g.role +
      (g.architecturalRole.role ? " · " + g.architecturalRole.role : ""),
    ...name(g),
    ...guidance(g),
    "",
    "Local contracts",
  ];
  for (const id of g.localContracts) lines.push("  " + id);
  if (!g.localContracts.length) lines.push("  None");
  if (g.policyWeight) lines.push(...weight(g.policyWeight));
  const count = g.defaultContracts.length;
  const noun = count === 1 ? "contract" : "contracts";
  lines.push(
    "",
    `Defaults  ${count} broader ${noun} · details in --json`,
    "Example  " + example(g),
  );
  group(lines, "Clauses", g.clauses);
  group(lines, "Imports", g.allowed);
  group(lines, "Hazards", g.hazards);
  group(lines, "Effects", g.effects);
  const related = g.footprint.filter((path) => !/(^|\/)\.contracts\//u.test(path));
  group(
    lines,
    "Consumers and manifests",
    related.filter((path) => !generated.has(path)),
  );
  group(
    lines,
    "Generated files",
    related.filter((path) => generated.has(path)),
  );
  lines.push(...g.gaps.filter((gap) => gap !== missingExample(g.path)));
  return lines;
}
function group(lines: string[], label: string, items: readonly string[]) {
  if (!items.length) return;
  const shown = items.slice(0, 3);
  const more = items.length - shown.length;
  lines.push(
    label +
      " (" +
      items.length +
      ")  " +
      shown.join(", ") +
      (more ? "  +" + more + " more in --json" : ""),
  );
}
function sync(r: SyncReport) {
  const rebind = rebindWarnings(r);
  const lines = [
    ...rebind,
    "Tenet · " + r.outcome,
    r.selected.map((p) => p.id).join(", "),
    ...r.conflicts,
    ...(r.unsupported ?? []),
  ];
  debt(lines, r, rebind);
  if (r.legacy) lines.push(JSON.stringify(r.legacy));
  if (r.dryRun)
    lines.push(
      ...pressure(r.health.pressure),
      ...scopeChange(r.scopePreview),
      ...r.after.split("\n"),
    );
  return lines;
}
function debt(lines: string[], r: SyncReport, rebind: string[]) {
  const detail = r.adoption ?? r.active_ratchet;
  if (detail) {
    if (rebind.length)
      lines.splice(
        rebind.length,
        0,
        "Review .contracts/decisions.yaml with the owner before checking.",
      );
    lines.push(...detail.gaps.filter((g) => !rebind.includes(g)));
    lines.push(
      "Size debt  " +
        detail.count +
        " subjects · " +
        detail.excess_lines +
        " excess lines · " +
        detail.covered +
        " covered",
    );
    if (detail.authority) lines.push("Authority  " + detail.authority + " · " + detail.owner);
    if (detail.seed || detail.proposed_seed)
      lines.push("Seed  " + (detail.seed ?? detail.proposed_seed));
    lines.push("Use --json for subjects and authority digests.");
  }
}
function ask(r: AskReport) {
  const lines = [...r.record.split("\n"), ...(r.answer?.split("\n") ?? [])];
  for (const c of r.citations) {
    const l = c.location;
    const ref = c.run + (c.finding ? "/" + c.finding : "");
    lines.push(
      [
        ref,
        c.worker ? "worker " + c.worker : null,
        c.entry ? "entry " + c.entry : null,
        l ? l.path + ":" + l.line + "–" + l.endLine : c.artifact,
      ]
        .filter(Boolean)
        .join(" · "),
    );
  }
  return [...lines, ...r.missing];
}
export function text(
  r: StatusReport | SyncReport | AskReport,
  generated: ReadonlySet<string> = new Set(),
) {
  const lines =
    r.schema === "tenet.status/3"
      ? status(r, generated)
      : r.schema === "tenet.sync/3"
        ? sync(r)
        : ask(r);
  return lines.map(clean).join("\n") + "\n";
}
