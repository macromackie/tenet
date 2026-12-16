import type { StatusReport, AskReport, SyncReport } from "../../check/index.ts";
import { rebindWarnings } from "../sync.ts";
import { clean } from "../renderer.ts";
function status(r: StatusReport, generated: ReadonlySet<string>) {
  const lines = [
    "Tenet · " + (r.latest ? r.latest + (r.fresh ? " current" : " stale") : "no recorded check"),
    "Standards  " + (r.standards.join(", ") || "none"),
    "Contracts  " + r.health.scopes.length,
  ];
  for (const path of r.health.empty_scopes) lines.push("Empty scope  " + path);
  for (const miss of r.health.unmatched_includes) lines.push("Unmatched  " + miss.glob);
  for (const language of r.health.languages) lines.push(language.language + "  " + language.status);
  const g = r.guide;
  if (g) guide(lines, g, generated);
  return [...lines, ...r.next];
}
function guide(
  lines: string[],
  g: NonNullable<StatusReport["guide"]>,
  generated: ReadonlySet<string>,
) {
  lines.push(
    "",
    g.path + (g.hypothetical ? " (planned)" : ""),
    "Owner  " + (g.owner ?? "unassigned") + " · " + g.role,
    "Example  " + (g.example ?? "unverified"),
  );
  group(lines, "Imports", g.allowed);
  group(lines, "Hazards", g.hazards);
  group(lines, "Effects", g.effects);
  group(lines, "Requirements", g.clauses);
  const groups = Map.groupBy(g.footprint, (path) => {
    if (/(^|\/)\.contracts\//u.test(path)) return "Contracts";
    if (generated.has(path)) return "Generated files";
    return "Consumers and manifests";
  });
  if (groups.size) lines.push("Related files");
  for (const [label, paths] of groups) group(lines, "  " + label, paths);
  lines.push(...g.gaps);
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
  if (r.dryRun) lines.push(...r.after.split("\n"));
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
