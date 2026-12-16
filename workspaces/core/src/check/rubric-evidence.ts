import { Effect, Schema as S } from "effect";
import { Digest, fingerprint, hashBytes, type Snapshot } from "../snapshot/index.ts";
import { Location } from "../tools/index.ts";
import { validateSpan } from "./validation.ts";
import { decode, failure, problem } from "./errors.ts";
import { criteria, CriterionId, rubric, text } from "./rubric.ts";

const limit = 1536;
const excerpt = S.Struct({
  ref: Digest,
  location: Location,
  source: Digest,
  quote: text.check(S.isMaxLength(limit)),
});
const bounded = S.Array(text).check(S.isMaxLength(16), S.isUnique());
export const Packet = S.Struct({
  schema: S.Literal("tenet.rubric-evidence/1"),
  criterion: CriterionId,
  subject: text,
  rubric: Digest,
  snapshot: Digest,
  question: text,
  evidence: text,
  facts: bounded,
  counterevidence: bounded,
  excerpts: S.Array(excerpt).check(S.isMaxLength(8)),
  withheld: S.Natural,
}).check(S.makeFilter((p) => new Set(p.excerpts.map((e) => e.ref)).size === p.excerpts.length));
export type Packet = typeof Packet.Type;
export type Subject = Pick<Packet, "criterion" | "subject" | "facts" | "counterevidence"> & {
  locations: readonly Location[];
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
function facts(values: readonly string[]) {
  return [...new Set(values)]
    .filter((v) => safe(v) && !!v.trim() && v.length <= 2048)
    .sort()
    .slice(0, 16);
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
  const rows = source.slice(start, start + limit + 1).split("\n");
  let end = start;
  for (const [i, row] of rows.entries()) {
    if (!safe(row)) break;
    end += row.length + (i ? 1 : 0);
  }
  return end;
}
function span(source: string, location: Location) {
  const { line, column, endLine, endColumn } = location;
  const start = offset(source, line, column);
  let end = offset(source, endLine, endColumn);
  if (start < 0 || end < start) return;
  if (start === end) end = contextEnd(source, start);
  if (!clean(source, start, end)) return;
  end = Math.min(end, start + limit);
  if (/[\uDC00-\uDFFF]/u.test(source.charAt(end))) end--;
  const quote = source.slice(start, end);
  if (!quote.trim()) return;
  const lines = quote.split("\n");
  const lastColumn = quote.length - quote.lastIndexOf("\n") + (lines.length === 1 ? column - 1 : 0);
  return {
    quote,
    location: { ...location, endLine: line + lines.length - 1, endColumn: lastColumn },
  };
}

function eligible(at: Location) {
  return S.is(Location)(at) && safe(at.path) && !/(^|\/)\.env(?:\.|$)/iu.test(at.path);
}
const extract = Effect.fnUntraced(function* (snapshot: Snapshot, at: Location) {
  if (!eligible(at)) return;
  const file = snapshot.file(at.path);
  if (!file || file.mode === "symlink") return;
  const raw = yield* snapshot.bytes(file.hash).pipe(Effect.mapError(failure));
  if (hashBytes(raw) !== file.hash) return yield* problem("Changed rubric source");
  const source = new TextDecoder("utf8", { ignoreBOM: true }).decode(raw);
  if (source.includes("\0") || /-----BEGIN [^\n]*PRIVATE KEY-----/u.test(source)) return;
  const part = span(source, at);
  if (!part || !validateSpan(raw, part.location, part.quote)) return;
  return { ...part, source: file.hash, ref: fingerprint([file.hash, part.location, part.quote]) };
});

export const evidencePacket = Effect.fn("tenet.check.rubric.evidence")(function* (
  snapshot: Snapshot,
  input: Subject,
) {
  const { criterion, subject } = input;
  if (!safe(subject)) return yield* problem("Sensitive rubric subject", "disclosure");
  const { question, evidence } = criteria[criterion];
  const excerpts = new Map<string, typeof excerpt.Type>();
  const locations = [...input.locations].sort((a, b) =>
    a.path === b.path
      ? a.line - b.line || a.column - b.column || a.endLine - b.endLine || a.endColumn - b.endColumn
      : a.path < b.path
        ? -1
        : 1,
  );
  for (const location of locations.slice(0, 8)) {
    const item = yield* extract(snapshot, location);
    if (item) excerpts.set(item.ref, item);
  }
  const selected = facts(input.facts);
  const counterevidence = facts(input.counterevidence);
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
    excerpts: [...excerpts.values()],
    withheld:
      locations.length -
      excerpts.size +
      input.facts.length -
      selected.length +
      input.counterevidence.length -
      counterevidence.length,
  });
});
