import { locations } from "./vocabulary.ts";
import { Schema } from "effect";
import type { HistoryCitation } from "../check/index.ts";
import type { RecordContext } from "./record.ts";
import { label } from "./history.ts";
import { handle } from "./handles.ts";
import { redact } from "./errors.ts";

const structured = Schema.decodeUnknownOption(
  Schema.fromJsonString(
    Schema.Struct({
      answer: Schema.NonEmptyString,
      citations: Schema.Array(Schema.NonEmptyString),
    }),
  ),
  { onExcessProperty: "error" },
);
function parse(text: string) {
  if (!text.startsWith("{")) return { answer: text, citations: [] };
  const result = structured(text);
  if (result._tag === "Some") return result.value;
  return;
}
type Viewed = Map<string, HistoryCitation>;
function allowed(source: RecordContext, viewed: Viewed) {
  const { first, findings, refs, histories } = source;
  const ids = new Set([...viewed.keys(), ...refs.keys()]);
  for (const h of histories) ids.add(h.doc.run);
  for (const f of findings) {
    ids.add(f.id);
    ids.add(first.doc.run + "/" + f.id);
  }
  for (const id of workIds(source)) ids.add(id);
  for (const c of [...refs.values(), ...viewed.values()]) {
    if (c.worker) ids.add(c.worker);
    if (c.entry !== null) ids.add("entry " + c.entry);
    if (c.conversation !== null) ids.add("conversation " + c.conversation);
    if (c.artifact) ids.add(c.artifact);
  }
  ids.add(first.archive.report.head);
  return ids;
}
function workIds({ first, claims }: RecordContext) {
  const ids = new Set(claims.map((id) => handle(first.doc.claims, id)));
  for (const d of first.doc.decisions) if (claims.includes(d.part.claim)) ids.add(d.id);
  for (const b of first.doc.batches)
    if (b.parts.some((p) => claims.includes(p.claim))) ids.add(b.id);
  for (const p of first.doc.proposals) if (claims.includes(p.claim)) ids.add(p.id);
  return ids;
}
const token = /\b(?:b3:[a-f0-9]+|R\d+\/F\d+|[RFCEWHDBV]\d+)\b/gu;
const entry = /\b(entry|conversation)(?:[_ -]?id)?[\s:#=_"'`]*(\d+)\b/giu;
function identifiers(text: string, ids: Set<string>, links: HistoryCitation[]) {
  for (const [id] of text.matchAll(token)) if (!ids.has(id)) return false;
  for (const [, kind, n] of text.matchAll(entry))
    if (!ids.has(kind?.toLowerCase() + " " + n)) return false;
  return paired(text.replace(/[`*_]/gu, ""), links);
}
function paired(text: string, links: HistoryCitation[]) {
  const reverse = /\bentry\s*#?(\d+)(?:\s+(?:by|from|of)\s+|[,·:/ -]+)(?:worker\s+)?(W\d+)\b/giu;
  for (const [, n, worker] of text.matchAll(reverse)) {
    if (!links.some((c) => c.entry === Number(n) && c.worker === worker)) return false;
  }
  const pair =
    /\b(?:(W\d+)(?:[,·:/ -]+conversation\s*#?(\d+))?|conversation\s*#?(\d+))(?:[,·:/ -]+|\s+(?:at|in)\s+)entry\s*#?(\d+)\b/giu;
  for (const [, worker, paired, conversation, n] of text.matchAll(pair)) {
    const candidates = links.filter((c) => c.entry === Number(n));
    if (
      !candidates.some(
        (c) =>
          (!worker || c.worker === worker) &&
          (!(paired ?? conversation) || c.conversation === Number(paired ?? conversation)),
      )
    )
      return false;
  }
  return true;
}

function verified(
  value: { answer: string; citations: readonly string[] },
  source: RecordContext,
  viewed: Viewed,
) {
  const ids = allowed(source, viewed);
  const links = [...source.links, ...viewed.values()];
  const cited = [value.answer, ...value.citations].join("\n");
  if (!identifiers(cited, ids, links) || !locations(value.answer, source, links, ids, true))
    return false;
  if (value.citations.some((id) => !locations(id, source, links, ids, false))) return false;
  return value.citations.every((id) => ids.has(id) || links.some((c) => label(c) === id));
}
function reportPointer({ first, focus }: RecordContext): HistoryCitation {
  return {
    run: first.doc.run,
    finding: focus?.id ?? null,
    worker: null,
    entry: null,
    conversation: null,
    call: null,
    artifact: first.archive.seal.report,
    location: focus?.location ?? null,
  };
}
export function resolveCitations(text: string | null, source: RecordContext, viewed: Viewed) {
  if (!text) return null;
  const value = parse(text);
  if (!value?.answer.trim() || !verified(value, source, viewed)) return null;
  const answer = value.answer.replace(/\[(H\d+)\]/gu, (match, id: string) => {
    const citation = viewed.get(id);
    return citation ? label(citation) : match;
  });
  const cited = new Set([value.answer, ...value.citations].join(" ").match(token));
  const citations = attachments(source, viewed, cited);
  if (!citations.length || !groundedProbe(source, citations)) return null;
  const missing = new Set(citations.map(label).filter((text) => !answer.includes(text)));
  return { answer: redact([answer, ...missing].join("\n")), citations };
}
function groundedProbe(source: RecordContext, citations: HistoryCitation[]) {
  const { focus, first } = source;
  if (!focus || !first.doc.evidence.some((e) => e.receipt && focus.confirmedBy.includes(e.receipt)))
    return true;
  // A stored receipt alone cannot establish which agent observed a diagnostic.
  const linked = citations.every(
    (c) => c.entry !== null && c.conversation !== null && c.worker && c.call,
  );
  return (
    linked &&
    citations.some(
      (c) => c.finding === focus.id && c.artifact && focus.confirmedBy.includes(c.artifact),
    )
  );
}
function attachments(source: RecordContext, viewed: Viewed, cited: Set<string>) {
  const selected = new Set(viewed.values());
  if (source.focus && !source.links.some((c) => c.finding === source.focus?.id))
    selected.add(reportPointer(source));
  for (const [id, c] of source.refs)
    if (source.focus || !viewed.size || cited.has(id)) selected.add(c);
  if (!selected.size && cited.has(source.first.doc.run)) selected.add(reportPointer(source));
  const unique = new Map(Array.from(selected, (c) => [JSON.stringify(c), c]));
  return [...unique.values()];
}
