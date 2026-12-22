import { observedLink } from "./receipt-lookup.ts";
import { recorded } from "../inspection/probe-receipts.ts";
import { vocabulary } from "./vocabulary.ts";
import type { Evidence, HistoryCitation, Finding } from "../../check/index.ts";
import type { Digest } from "../../snapshot/index.ts";
import { handle } from "../journal/handles.ts";
import { cite } from "./history-queries.ts";
import type { History } from "./load-archive.ts";
import { redact } from "../journal/review-errors.ts";

function fallbackCitation(h: History, e: Evidence, focus?: Finding): HistoryCitation | undefined {
  if (!e.receipt) return;
  return {
    run: h.doc.run,
    finding: focus?.id ?? null,
    worker: null,
    entry: null,
    conversation: null,
    location: focus?.location ?? null,
    artifact: e.receipt,
    call: null,
  };
}

function observation(h: History, e: Evidence, focus?: Finding): HistoryCitation | undefined {
  const link = observedLink(h, e);
  if (!link) return fallbackCitation(h, e, focus);
  return {
    ...cite(h, link, focus?.id ?? null),
    artifact: e.excerpt,
    location: e.location ?? focus?.location ?? null,
  };
}

function originalEvidence(h: History, e: Evidence) {
  if (!e.origin) return e;
  const ids = e.origin.evidence;
  return h.doc.evidence.find(
    (x) =>
      x.claim === e.claim &&
      x.excerpt === e.excerpt &&
      x.call === e.call &&
      x.conversation === e.conversation &&
      !x.origin &&
      ids.includes(x.id),
  );
}
function references(
  first: History,
  histories: History[],
  claims: readonly Digest[],
  focus?: Finding,
) {
  const refs = new Map<string, HistoryCitation>();
  for (const e of first.doc.evidence) {
    if (!claims.includes(e.claim) || (focus && !focus.evidence.includes(e.id))) continue;
    const h = e.origin ? histories.find((h) => h.doc.run === e.origin?.run) : first;
    if (!h) continue;
    const original = originalEvidence(h, e);
    if (!original) continue;
    const citation = observation(h, original, h === first ? focus : undefined);
    if (citation) refs.set(e.id, citation);
  }
  return refs;
}
function location(l: HistoryCitation["location"]) {
  return l ? l.path + ":" + l.line + ":" + l.column + "–" + l.endLine + ":" + l.endColumn : "";
}
function pointer(id: string, c: HistoryCitation) {
  const entry =
    c.entry === null
      ? "probe receipt " + c.artifact
      : c.worker + " conversation " + c.conversation + " entry " + c.entry;
  return [id, c.run, entry, location(c.location)].join(" ");
}
function probeSummary(h: History, claims: readonly Digest[], findings: Finding[]) {
  const lines = [];
  const relevant = new Set(findings.flatMap((f) => f.confirmedBy));
  for (const [object, receipt] of h.receipts) {
    if (
      findings.length
        ? !relevant.has(object)
        : !h.doc.evidence.some((e) => e.receipt === object && claims.includes(e.claim))
    )
      continue;
    lines.push(
      [
        "Probe",
        receipt.adapter,
        receipt.result,
        recorded(receipt).length + " diagnostics",
        object,
      ].join(" · "),
    );
  }

  return lines;
}
function summary(h: History, claims: readonly Digest[], findings: Finding[]) {
  const { report: r } = h.archive;
  const lines = [
    "Recorded " + r.run + " · " + r.head + " · exit " + r.exit,
    r.stale ? "The checkout changed during review." : "Current checkout state unknown.",
  ];
  for (const f of findings) {
    lines.push(
      [
        r.run + "/" + f.id,
        f.code,
        f.subject,
        location(f.location),
        f.clauses.join(", "),
        f.evidence.join(", "),
      ].join(" · "),
      f.observed + " · " + f.consequence + " · expected " + f.expected + " · advice " + f.guidance,
    );
  }
  for (const c of r.claims.filter((c) => claims.includes(c.id))) {
    lines.push(
      [handle(r.claims, c.id), c.clause, c.state, c.cell, "attempt " + c.attempt].join(" · ") +
        (c.origin ? " from " + c.origin.run : ""),
    );
    for (const d of h.doc.decisions)
      if (c.decisions.includes(d.id)) lines.push(d.worker + " · " + d.reason);
  }
  lines.push(...probeSummary(h, claims, findings));
  for (const gap of r.gaps)
    if (!gap.claim || claims.includes(gap.claim)) lines.push("Gap · " + gap.reason);
  return redact(lines.join("\n"));
}
function bounded(lines: Iterable<string>, limit: number) {
  const kept = [];
  for (const line of lines) {
    limit -= Buffer.byteLength(line) + 1;
    if (limit < 0) {
      kept.push("More in history_list and history_read.");
      break;
    }
    kept.push(line);
  }
  return kept.join("\n");
}
export function verifiedRecord(
  first: History,
  histories: History[],
  claims: readonly Digest[],
  finding: string | null,
) {
  const { report } = first.archive;
  const findings = report.findings.filter((f) =>
    finding ? f.id === finding : f.claims.some((id) => claims.includes(id)),
  );
  const focus = findings.find((f) => f.id === finding);
  const refs = references(first, histories, claims, focus);
  const record = summary(first, claims, findings);
  const visible = bounded(record.split("\n"), 11000);
  const prompt = redact(
    [
      "Verified record for " + report.run + (finding ? "/" + finding : ""),
      visible,
      "Evidence and history pointers (use history_read for entry contents)",
      bounded(
        refs.entries().map(([id, c]) => pointer(id, c)),
        4000,
      ),
      "Available runs: " +
        histories
          .slice(0, 64)
          .map((h) => h.doc.run)
          .join(", "),
    ].join("\n"),
  );
  return {
    first,
    histories,
    claims,
    findings,
    focus,
    refs,
    links: [...new Map(Array.from(refs.values(), (c) => [JSON.stringify(c), c])).values()],
    record,
    prompt,
    names: vocabulary(visible),
  };
}
export type RecordContext = ReturnType<typeof verifiedRecord>;
