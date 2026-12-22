import { Effect, Schema as S } from "effect";
import { type Digest, fingerprint, hashBytes, type Snapshot } from "../../snapshot/index.ts";
import { Location } from "../../tools/index.ts";
import { validateSpan } from "../evidence/source-spans.ts";
import { decode, failure, problem } from "../evidence/check-errors.ts";
import { criteria, type CriterionId, rubric } from "./criteria.ts";
import { counterpart, Packet, excerptLimit } from "./rubric-grounding.ts";
import type { RubricEvidenceRole } from "./rubric-audit.ts";

export { counterpart };

export type Site = Location & { role?: RubricEvidenceRole };
export type Subject = Pick<Packet, "criterion" | "subject" | "facts" | "counterevidence"> & {
  locations: readonly Site[];
  peers?: readonly Location[];
  profile?: { role: string; owner: string; size: number };
};

const credential =
  /\b(?:authorization|(?:set-)?cookie|[\w-]*(?:token|password|secret|api[_-]?key))["']?\s*[:=]|\b(?:Bearer\s+|Basic\s+|sk-|gh[pousr]_|github_pat_|xox[baprs]-)|-----BEGIN [^\n]*PRIVATE KEY-----/iu;
function safe(value: string) {
  return !credential.test(value) && value.isWellFormed();
}
export function eligibleSubject(subject: string) {
  return safe(subject) && subject.length <= 2048 && !!subject.trim();
}
function facts(values: readonly string[], omitted: Omissions) {
  const distinct = new Set(values);
  omitted.duplicate += values.length - distinct.size;
  const result: string[] = [];
  for (const value of distinct) {
    if (!safe(value)) omitted.sensitive++;
    else if (!value.trim() || value.length > 2048) omitted.unavailable++;
    else result.push(value);
  }
  omitted.capacity += Math.max(0, result.length - 16);
  return result.sort().slice(0, 16);
}

function offset(source: string, line: number, column: number) {
  let start = 0;
  for (let i = 1; i < line; i++) {
    const lf = source.indexOf("\n", start);
    if (lf < 0) return -1;
    start = lf + 1;
  }
  const next = source.indexOf("\n", start);
  const result = start + column - 1;
  return result <= (next < 0 ? source.length : next) ? result : -1;
}

function clean(source: string, start: number, end: number) {
  const first = source.lastIndexOf("\n", start - 1) + 1;
  const last = source.indexOf("\n", end);
  return safe(source.slice(first, last < 0 ? undefined : last));
}
function contextEnd(source: string, start: number) {
  const rows = source.slice(start, start + excerptLimit + 1).split("\n");
  let end = start;
  for (const [i, row] of rows.entries()) {
    if (!safe(row)) break;
    end += row.length + (i ? 1 : 0);
  }
  return end;
}
type Part = { role: RubricEvidenceRole; order: number; start: number; end: number; at: Location };
type Omissions = { -readonly [K in keyof NonNullable<Packet["omissions"]>]: number };
function part(source: string, at: Location, omitted: Omissions) {
  const start = offset(source, at.line, at.column);
  let end = offset(source, at.endLine, at.endColumn);
  if (!S.is(Location)(at) || start < 0 || end < start) {
    omitted.unavailable++;
    return;
  }
  if (start === end) end = contextEnd(source, start);
  if (!clean(source, start, end)) {
    omitted.sensitive++;
    return;
  }
  end = Math.min(end, start + excerptLimit);
  if (/[\uDC00-\uDFFF]/u.test(source.charAt(end))) end--;
  if (!source.slice(start, end).trim() || /[\uDC00-\uDFFF]/u.test(source.charAt(start))) {
    omitted.unavailable++;
    return;
  }
  return { start, end };
}
function merged(parts: Part[], omitted: Omissions) {
  const result: Part[] = [];
  for (const item of parts.sort(
    (a, b) =>
      (a.role < b.role ? -1 : a.role > b.role ? 1 : 0) || a.start - b.start || a.order - b.order,
  )) {
    const last = result.at(-1);
    if (!last || last.end <= item.start || last.role !== item.role) {
      result.push(item);
      continue;
    }
    if (item.end - last.start <= excerptLimit) {
      last.end = Math.max(last.end, item.end);
      last.order = Math.min(last.order, item.order);
    } else if (item.order < last.order) result[result.length - 1] = item;
    omitted.duplicate++;
  }
  return separate(result, omitted);
}

function separate(parts: Part[], omitted: Omissions) {
  // Distinct roles need distinct witnesses. Drop overlapping controls and end context at the next witness.
  const primary = parts.filter((p) => p.role !== "peer");
  const kept = parts.filter(
    (p) => p.role !== "peer" || !primary.some((q) => p.start < q.end && p.end > q.start),
  );
  kept.sort((a, b) => a.start - b.start || a.order - b.order);
  const result: Part[] = [];
  for (const part of kept) {
    const previous = result.at(-1);
    if (previous?.start === part.start) continue;
    if (previous) previous.end = Math.min(previous.end, part.start);
    result.push(part);
  }
  omitted.duplicate += parts.length - result.length;
  return result;
}
function excerptFor(source: string, hash: Digest, p: Part) {
  const quote = source.slice(p.start, p.end);
  const lines = quote.split("\n").length;
  const endColumn = quote.length - quote.lastIndexOf("\n") + (lines === 1 ? p.at.column - 1 : 0);
  const location = { ...p.at, endLine: p.at.line + lines - 1, endColumn };
  return { quote, location, source: hash, role: p.role, ref: fingerprint([hash, location, quote]) };
}
function sites(input: Subject) {
  const peers = (input.peers ?? []).map((site) => ({ ...site, role: "peer" as const }));
  return [...input.locations, ...peers].map(({ role, ...at }, order) => ({
    role: role ?? (order === 0 ? ("subject" as const) : ("peer" as const)),
    at,
    order,
  }));
}
function partsFor(source: string, items: ReturnType<typeof sites>, omitted: Omissions) {
  const parts: Part[] = [];
  for (const item of items) {
    const span = part(source, item.at, omitted);
    if (span)
      parts.push({
        role: item.role,
        at: item.at,
        order: item.order,
        start: span.start,
        end: span.end,
      });
  }
  return parts;
}
function sensitiveSource(source: string) {
  return source.includes("\0") || /-----BEGIN [^\n]*PRIVATE KEY-----/u.test(source);
}
function usable(raw: Uint8Array, item: ReturnType<typeof excerptFor>) {
  return !!item.quote.trim() && validateSpan(raw, item.location, item.quote);
}
const windows = Effect.fnUntraced(function* (
  snapshot: Snapshot,
  input: Subject,
  omitted: Omissions,
) {
  const candidates = [];
  for (const [path, items] of Map.groupBy(sites(input), (s) => s.at.path)) {
    if (!safe(path) || /(^|\/)\.env(?:\.|$)/iu.test(path)) {
      omitted.sensitive += items.length;
      continue;
    }
    const file = snapshot.file(path);
    if (!file || file.mode === "symlink") {
      omitted.unavailable += items.length;
      continue;
    }
    const raw = yield* snapshot.bytes(file.hash).pipe(Effect.mapError(failure));
    if (hashBytes(raw) !== file.hash) return yield* problem("Changed rubric source");
    const source = new TextDecoder("utf8", { ignoreBOM: true }).decode(raw);
    if (sensitiveSource(source)) {
      omitted.sensitive += items.length;
      continue;
    }
    const parts = partsFor(source, items, omitted);
    for (const p of merged(parts, omitted)) {
      const item = excerptFor(source, file.hash, p);
      if (usable(raw, item)) candidates.push({ order: p.order, item });
      else omitted.unavailable++;
    }
  }
  return candidates.sort((a, b) => a.order - b.order).map((c) => c.item);
});
function reserve(items: Packet["excerpts"], criterion: CriterionId, omitted: Omissions) {
  const chosen = new Map<string, Packet["excerpts"][number]>();
  for (const role of ["subject", counterpart[criterion]]) {
    const first = items.find((e) => e.role === role && !chosen.has(e.ref));
    if (first) chosen.set(first.ref, first);
  }
  for (const item of items) if (!chosen.has(item.ref)) chosen.set(item.ref, item);
  omitted.duplicate += items.length - chosen.size;
  omitted.capacity += Math.max(0, chosen.size - 8);
  return [...chosen.values()].slice(0, 8);
}

export const evidencePacket = Effect.fn("tenet.check.rubric.evidence")(function* (
  snapshot: Snapshot,
  input: Subject,
) {
  const { criterion, subject } = input;
  if (!safe(subject)) return yield* problem("Sensitive rubric subject", "disclosure");
  const { question, evidence } = criteria[criterion];
  const omissions = { unavailable: 0, sensitive: 0, duplicate: 0, capacity: 0 };
  const excerpts = reserve(yield* windows(snapshot, input, omissions), criterion, omissions);
  const selected = facts(input.facts, omissions);
  const counterevidence = facts(input.counterevidence, omissions);
  return yield* decode(Packet, {
    schema: "tenet.rubric-evidence/1",
    criterion,
    subject,
    rubric,
    snapshot: snapshot.id,
    question,
    evidence,
    facts: selected,
    counterevidence,
    excerpts,
    omissions,
    withheld: Object.values(omissions).reduce((s, n) => s + n, 0),
  });
});
