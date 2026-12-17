import type { StatusReport, AskReport, SyncReport } from "../../check/index.ts";
import { missingExample } from "../../contracts/index.ts";
import { rebindWarnings } from "../sync.ts";
import { pressure, scopeChange, summary, trends, weight } from "./maintenance.ts";
import { posix } from "node:path";
import { clean, fit } from "../renderer.ts";
type EffectiveContract = NonNullable<StatusReport["inventory"]>["contracts"][number];
function status(r: StatusReport) {
  const { inventory, guide, latest } = r;
  const evidence = latest ? latest + (r.fresh ? " current" : " stale") : "no verified check";
  const lines = ["Tenet · " + evidence];
  if (guide) {
    const doc = inventory?.contracts.find((c) => c.path === guide.path);
    lines.push(...(doc ? detail(doc) : placement({ r, g: guide })));
    return [...lines, "", ...r.next];
  }
  lines.push(...overview(r));
  for (const path of r.health.empty_scopes) lines.push("Empty scope  " + path);
  for (const miss of r.health.unmatched_includes) lines.push("Unmatched  " + miss.glob);
  for (const language of r.health.languages) lines.push(language.language + "  " + language.status);
  lines.push(...pressure(r.health.pressure), ...trends(r.testTrends));
  if (r.rubric) lines.push("", ...summary(r.rubric));
  return [...lines, "", ...r.next];
}

function overview({ inventory, standards }: StatusReport) {
  const lines = [];
  const docs = inventory?.contracts ?? [];
  const packs = inventory?.packs ?? [];
  const clauses = docs.reduce((n, c) => n + c.clauses.length, 0);
  const rules = packs.reduce((n, p) => n + p.rules.length, 0);
  lines.push(
    docs.length + " authored contracts · " + clauses + " clauses",
    rules + " standard rules · " + (standards.join(" · ") || "none adopted"),
  );
  if (docs.length) lines.push("", "Authored contracts");
  const width = Math.max(0, ...docs.map((d) => d.id.length));
  for (const doc of docs) {
    const summary = fit([doc.title, doc.clauses[0]?.heading].join(" · "), 72);
    lines.push(
      "  " + doc.id.padEnd(width) + "  " + String(doc.clauses.length).padStart(2) + "  " + summary,
    );
  }
  if (docs[0]) lines.push("", "Inspect  tenet status " + docs[0].path);
  return [...lines, ...standardsList(packs)];
}

function standardsList(packs: NonNullable<StatusReport["inventory"]>["packs"]) {
  const lines = [];
  for (const pack of packs) {
    const parents = pack.parents.length ? " · includes " + pack.parents.join(", ") : "";
    lines.push("", pack.id + parents);
    for (const { rule } of pack.rules) {
      const mechanism = rule.binding ?? rule.tool ?? "embedded";
      lines.push("  " + rule.clause + " · " + mechanism + " · " + fit(rule.text, 72));
    }
  }
  return lines;
}

function detail(doc: EffectiveContract) {
  const lines = [
    doc.id + " · " + doc.title,
    "Owner  " + doc.owner + " · " + doc.kind,
    "Scope  " + doc.matched + " files under " + (doc.root || "."),
  ];
  for (const p of doc.patterns) lines.push("  " + p.glob + "  (" + p.matches + ")");
  lines.push("", "Enforcement");
  for (const c of doc.clauses) {
    const parents = c.parents.map((id) => "implements " + id);
    const binding = ["semantic review", ...parents];
    if (c.command) binding.push("declared " + JSON.stringify(c.command));
    lines.push(
      "  " + c.id + " · " + c.heading + "  L" + c.range.startLine + "–" + c.range.endLine,
      "    " + binding.join(" · "),
    );
    if (c.checkFiles?.length) lines.push("    Inputs  " + c.checkFiles.join(", "));
    if (c.replaces?.length) lines.push("    Replaces  " + c.replaces.join(", "));
  }
  return [...lines, "", ...example({ doc }), "Source  " + doc.path];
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

function example({ doc, guide }: { doc: EffectiveContract; guide?: Guide }) {
  if (!doc.example) return [];
  const { spec, visibility } = doc.example;
  const path = posix.join(doc.root, spec.path);
  const blocked = guide?.exampleWithheld.find((e) => e.contract === doc.id);
  const reasons = blocked?.reasons ?? (visibility.state === "withheld" ? visibility.reasons : []);
  if (reasons.length) return ["Withheld · " + path + " (" + reasons.join(", ") + ")"];
  const target = [path, spec.export, spec.shape].filter(Boolean).join(" · ");
  const credit = visibility.state === "verified" ? "Verified" : "Nominated · verification pending";
  return ["Example  " + target + " · " + doc.id + " · " + credit];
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
    "Semantic rules",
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

function placement({ r, g }: { r: StatusReport; g: Guide }) {
  const docs = r.inventory?.contracts ?? [];

  const lines = [
    g.path + (g.hypothetical ? " (planned)" : ""),
    "Owner  " +
      [g.owner ?? "unassigned", g.role, g.architecturalRole.role].filter(Boolean).join(" · "),
    ...name(g),
  ];
  const ids = new Set(g.clauses.map((id) => id.split("#")[0]));
  for (const doc of docs) if (ids.has(doc.id)) lines.push(...example({ doc, guide: g }));
  if (g.policyWeight) lines.push(...weight(g.policyWeight));
  lines.push("", "Expected edits");
  for (const edit of r.edits ?? []) lines.push("  " + edit.path + " · " + edit.reason);
  lines.push(...applicable({ r, g }), ...guidance(g));
  group(lines, "Imports", g.allowed);
  group(lines, "Hazards", g.hazards);
  group(lines, "Effects", g.effects);
  lines.push(...g.gaps.filter((gap) => gap !== missingExample(g.path)));
  return lines;
}
function applicable({ r, g }: { r: StatusReport; g: Guide }) {
  if (!g.clauses.length) return [];
  const docs = r.inventory?.contracts ?? [];
  const headings = new Map(docs.flatMap((d) => d.clauses.map((c) => [c.id, c.heading])));
  const lines = ["", "Applicable clauses · most specific first"];
  for (const id of g.clauses) {
    const evidence = r.latestClaims?.filter((c) => c.clause === id && c.cell === "head/head") ?? [];
    const states = evidence.map((c) => c.state + (c.complete ? "" : " (partial)"));
    lines.push(["  " + id, headings.get(id), ...states].filter(Boolean).join(" · "));
  }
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
  ...[r]: [r: StatusReport | SyncReport | AskReport, generated?: ReadonlySet<string>]
) {
  const lines =
    r.schema === "tenet.status/3" ? status(r) : r.schema === "tenet.sync/3" ? sync(r) : ask(r);
  return lines.map(clean).join("\n") + "\n";
}
