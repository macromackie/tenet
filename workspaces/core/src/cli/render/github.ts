import { appendFileSync, openSync, closeSync, constants, fstatSync } from "node:fs";
import { isAbsolute } from "node:path";
import { Effect } from "effect";
import { type CheckReport, type ChecklistDoc, type Finding } from "../../check/index.ts";
import { heading, inherited, overview, gapLines } from "./report.ts";
import { clean, fit } from "../renderer.ts";
import { write, ioError, usage } from "../io.ts";
import type { IO } from "../definitions.ts";
function escape(value: string) {
  return Bun.stripANSI(value)
    .replaceAll("%", "%25")
    .replaceAll("\r", "%0D")
    .replaceAll("\n", "%0A");
}
function property(value: string) {
  return escape(value).replaceAll(":", "%3A").replaceAll(",", "%2C");
}
function confirmed(f: Finding) {
  return (
    f.status === "new" &&
    f.blocking &&
    f.cell.endsWith("/head") &&
    f.confirmedBy.length > 0 &&
    f.comparison?.refs.length &&
    ["absent", "worsened"].includes(f.comparison.basis)
  );
}
function baseOnly({ doc, f, path }: { doc: ChecklistDoc | undefined; f: Finding; path: string }) {
  const sources = doc?.evidence.filter(
    (e) => f.evidence.includes(e.id) && e.location?.path === path,
  );
  return sources?.length && sources.every((e) => e.side === "base");
}
function annotation({ r, f, doc }: { r: CheckReport; f: Finding; doc?: ChecklistDoc | undefined }) {
  const { addedLine: line, location: l } = f;
  if (!l || !line || r.stale || !confirmed(f)) return;
  if (line < l.line || line > l.endLine) return;
  if (baseOnly({ doc, f, path: l.path })) return;
  const title = property(r.run + "/" + f.id + " " + f.clauses.join(", "));
  const column = line === l.line ? ",col=" + l.column : "";
  const message = escape(
    [
      ...new Set([
        f.observed,
        f.consequence,
        f.expected,
        f.guidance,
        "Evidence " + f.evidence.join(", "),
      ]),
    ].join("\n"),
  );
  return (
    "::error file=" +
    property(l.path) +
    ",line=" +
    line +
    column +
    ",title=" +
    title +
    "::" +
    message +
    "\n"
  );
}

function item({ r, f }: { r: CheckReport; f: Finding }) {
  const loc = f.location;
  const at = loc ? " · " + loc.path + ":" + loc.line + ":" + loc.column : "";
  return [
    f.id + "  " + fit(f.observed, 180) + at,
    ...new Set([f.consequence, f.expected, f.guidance].map((line) => "    " + fit(line, 200))),
    "    " + f.clauses.join(", ") + " · tenet ask " + r.run + "/" + f.id,
  ];
}
function inheritedCount(count: number) {
  return count + " inherited finding" + (count === 1 ? "" : "s");
}
export function github(r: CheckReport, doc?: ChecklistDoc) {
  const annotations: string[] = [];
  const lines = overview(r);
  const sections = new Map<string, Finding[]>();
  for (const f of r.findings) {
    if (inherited({ r, f })) continue;
    const command = annotation({ r, f, doc });
    if (command) annotations.push(command);
    const label = command ? "On the diff" : section(f);
    sections.getOrInsertComputed(label, () => []).push(f);
  }
  for (const [title, group] of sections) {
    if (title === "Audit backlog") {
      lines.push("", inheritedCount(group.length) + " · tenet ask " + r.run);
      continue;
    }
    lines.push("", title + " · " + group.length);
    for (const f of group.slice(0, 8)) lines.push(...item({ r, f }));
    if (group.length > 8) lines.push("    " + (group.length - 8) + " more · tenet ask " + r.run);
  }
  if (r.gaps.length) lines.push("", "Incomplete", ...gapLines(r));
  lines.push("", r.counts.total + " rows · exit " + r.exit);
  const safe = lines
    .map((s) => clean(s).replaceAll("&", "&amp;").replaceAll("<", "&lt;").replaceAll(">", "&gt;"))
    .join("\n");
  return {
    annotations: annotations.join(""),
    summary:
      "### Tenet " + clean(r.run) + "\n\n**" + heading(r) + "**\n\n<pre>" + safe + "</pre>\n",
  };
}

function section(f: Finding) {
  if (!f.cell.endsWith("/head")) return "Base evidence";
  if (f.status === "new") return "Off-diff regressions";
  if (f.status === "existing") return "Audit backlog";
  return f.blocking ? "Confirmed violations · comparison unavailable" : "Comparison unavailable";
}
export const actions = Effect.fn("tenet.cli.actions")(function* (
  r: CheckReport,
  io: IO,
  doc?: ChecklistDoc,
) {
  const { annotations, summary } = github(r, doc);
  const path = (io.env ?? process.env).GITHUB_STEP_SUMMARY;
  if (!path) return yield* write(io.out, annotations + summary);
  if (!isAbsolute(path)) return yield* usage("Expected an absolute step summary path.");
  yield* Effect.try({
    try: () => {
      const flags =
        constants.O_WRONLY |
        constants.O_APPEND |
        constants.O_NOFOLLOW |
        constants.O_CREAT |
        constants.O_NONBLOCK;
      const fd = openSync(path, flags, 0o600);
      using fileHandle = {
        [Symbol.dispose]() {
          closeSync(fd);
        },
      };
      void fileHandle;
      const file = fstatSync(fd);
      if (!file.isFile() || file.nlink !== 1) return false;
      appendFileSync(fd, summary);
      return true;
    },
    catch: ioError,
  }).pipe(
    Effect.flatMap((ok) => (ok ? Effect.void : Effect.fail(usage("Unsafe step summary target.")))),
  );
  yield* write(io.out, annotations);
});
