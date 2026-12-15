import { Effect, Schema } from "effect";
import { ReviewCitationError } from "./errors.ts";
import type * as C from "../contracts/index.ts";
import * as E from "../evidence/index.ts";
import type { Investigation } from "./boundary.ts";
import type { Wording } from "./wording.ts";
import { source } from "./read.ts";

function invalid(message: string) {
  return new ReviewCitationError({ message });
}
function citationError(cause: unknown) {
  return cause instanceof ReviewCitationError
    ? cause
    : new ReviewCitationError({ message: String(cause), cause });
}

function offset(text: string, line: number, column: number) {
  let current = 1;
  let start = 0;
  for (const match of text.matchAll(/\r\n?|\n/gu)) {
    if (current === line) {
      if (start + column - 1 > match.index) return -1;
      return start + column - 1;
    }
    start = match.index + match[0].length;
    current++;
  }
  if (line !== current || start + column - 1 > text.length) return -1;
  return start + column - 1;
}

function positionAt(text: string, index: number) {
  let line = 1;
  let lineStart = 0;
  for (const match of text.matchAll(/\r\n?|\n/gu)) {
    const end = match.index + match[0].length;
    if (index < end) break;
    lineStart = end;
    line++;
  }
  return { line, column: index - lineStart + 1 };
}

function nearestMatch(text: string, needle: string, targetLine: number) {
  if (!needle) return -1;
  let best = -1;
  let bestDist = Infinity;
  let from = 0;
  while (from <= text.length) {
    const idx = text.indexOf(needle, from);
    if (idx < 0) break;
    const dist = Math.abs(positionAt(text, idx).line - targetLine);
    if (dist < bestDist) {
      best = idx;
      bestDist = dist;
    }
    from = idx + 1;
  }
  return best;
}

function mismatchHint(text: string, span: E.CitationSpan, start: number, end: number) {
  const exact = nearestMatch(text, span.quote, span.startLine);
  if (exact >= 0) {
    const s = positionAt(text, exact);
    const e = positionAt(text, exact + span.quote.length);
    return `Quote does not match source (exact match is startLine=${s.line}, startColumn=${s.column}, endLine=${e.line}, endColumn=${e.column})`;
  }
  const trimmed = span.quote.trim();
  const near = trimmed && trimmed !== span.quote ? nearestMatch(text, trimmed, span.startLine) : -1;
  if (near >= 0) {
    const s = positionAt(text, near);
    const e = positionAt(text, near + trimmed.length);
    return `Quote does not match source (trimmed text matches at startLine=${s.line}, startColumn=${s.column}, endLine=${e.line}, endColumn=${e.column})`;
  }
  if (start >= 0 && end >= start) {
    const actual = JSON.stringify(text.slice(start, end).slice(0, 80));
    return `Quote does not match source (span contains ${actual})`;
  }
  return `Quote does not match source (invalid line/column range for ${text.split(/\r\n?|\n/u).length}-line file)`;
}

export const verifyCitation = Effect.fnUntraced(function* (
  raw: unknown,
  investigation: Investigation,
) {
  const span = yield* E.citationSpan(raw);
  const file = yield* source(span.side, span.path, investigation);
  if (!file) return yield* invalid("Missing citation file");
  if (span.digest !== undefined && span.digest !== file.digest)
    return yield* invalid("Wrong citation digest");
  const start = offset(file.text, span.startLine, span.startColumn);
  const end = offset(file.text, span.endLine, span.endColumn);
  if (start < 0 || end < 0 || file.text.slice(start, end) !== span.quote)
    return yield* invalid(mismatchHint(file.text, span, start, end));
  return { ...span, digest: file.digest };
}, Effect.mapError(citationError));

function inside(clause: Wording, span: E.CitationSpan) {
  if (clause.side !== span.side || clause.path !== span.path || clause.digest !== span.digest)
    return false;
  if (span.startLine < clause.startLine || span.endLine > clause.endLine) return false;
  const start = offset(clause.body, span.startLine - clause.startLine + 1, span.startColumn);
  const end = offset(clause.body, span.endLine - clause.startLine + 1, span.endColumn);
  return (
    start >= 0 &&
    end >= 0 &&
    clause.body.slice(start, end) === span.quote &&
    /[\p{L}\p{N}]/u.test(span.quote)
  );
}

function cited(clause: Wording, clauses: readonly Wording[], raw: unknown) {
  if (!raw || typeof raw !== "object" || "imports" in raw) return false;
  if (!Schema.is(E.SemanticCitation)(raw)) return false;
  const span = raw;
  if (!inside(clause, span)) return false;
  const quote = span.quote.trim();
  if (quote === clause.body.trim()) return true;
  return !clauses.some((other) => other !== clause && other.body.includes(quote));
}

export function coversWording(clauses: readonly Wording[], citations: readonly unknown[]) {
  return clauses.every((clause) => citations.some((citation) => cited(clause, clauses, citation)));
}

export const verifyCitations = Effect.fnUntraced(function* (
  raw: unknown,
  investigation: Investigation,
) {
  const entries = yield* Schema.decodeUnknownEffect(Schema.NonEmptyArray(Schema.Unknown))(raw);
  const citations: E.SemanticCitation[] = [];
  for (const entry of entries) citations.push(yield* verifyCitation(entry, investigation));
  if (!citations.some((c) => primary(c, investigation)))
    return yield* invalid("Missing primary citation");
  if (!coversWording(investigation.wording, citations))
    return yield* invalid("Cite the base and every successor body");
  return citations;
}, Effect.mapError(citationError));

function primary(c: E.SemanticCitation, { item, side }: Investigation) {
  const target = item.target || item.subject;
  if (c.side !== side) return false;
  if (target === "." || c.path === target) return true;
  return item.scope !== "file" && c.path.startsWith(target + "/");
}

const citedImport = Effect.fnUntraced(function* (
  from: E.SemanticCitation,
  to: string,
  investigation: Investigation,
) {
  const { get, graph } = investigation.reader(from.side);
  const imports = yield* get(graph.imports, from.path);
  const match = imports.value.find(
    (edge) =>
      edge.to === to &&
      edge.line >= from.startLine &&
      edge.line <= from.endLine &&
      from.quote.includes(edge.specifier),
  );
  if (!match) return;
  return { ...from, imports: { path: to, specifier: match.specifier } };
}, Effect.mapError(citationError));

const participant = Effect.fnUntraced(function* (
  path: string,
  citations: E.SemanticCitation[],
  investigation: Investigation,
) {
  const sources = citations.filter((c) => primary(c, investigation));
  if (sources.some((c) => c.path === path)) return;
  const others = citations.filter((c) => c.side === investigation.side && c.path === path);
  for (const target of sources) {
    const dependency = yield* citedImport(target, path, investigation);
    if (dependency) return dependency;
    for (const other of others) {
      const caller = yield* citedImport(other, target.path, investigation);
      if (caller) return caller;
    }
  }
  return yield* invalid("No cited link to the assigned target");
}, Effect.mapError(citationError));

export const verifyDefect = Effect.fnUntraced(function* (
  failure: C.Defect,
  citations: E.SemanticCitation[],
  investigation: Investigation,
) {
  if (!E.coversDefect(investigation.item, failure, citations))
    return yield* invalid("Uncited defect");
  const link = yield* participant(failure.path, citations, investigation);
  const anchor = yield* verifyAnchor(failure, investigation);
  return link ? [anchor, link] : [anchor];
}, Effect.mapError(citationError));

const verifyAnchor = Effect.fnUntraced(function* (failure: C.Defect, investigation: Investigation) {
  const { side } = investigation;
  const { path, line, column, anchor } = failure;
  const file = yield* source(side, path, investigation);
  const code = file?.text.split(/\r\n?|\n/u)[line - 1];
  if (!file || !code || column > code.length) return yield* invalid("Invalid defect position");
  const literal = RegExp.escape(anchor);
  const token = /^[\p{ID_Continue}$]+$/u.test(anchor)
    ? `(?<![\\p{ID_Continue}$])${literal}(?![\\p{ID_Continue}$])`
    : literal;
  const pattern = new RegExp(token, "uy");
  const index = column - 1;
  pattern.lastIndex = index;
  if (pattern.exec(code)?.index !== index) {
    const onLine = code.indexOf(anchor);
    if (onLine >= 0)
      return yield* invalid(
        `Missing defect anchor (on line ${line}, starts at column ${onLine + 1})`,
      );
    const hit = nearestMatch(file.text, anchor, line);
    if (hit >= 0) {
      const pos = positionAt(file.text, hit);
      return yield* invalid(
        `Missing defect anchor (found at line ${pos.line}, column ${pos.column})`,
      );
    }
    return yield* invalid("Missing defect anchor");
  }
  return {
    side,
    path,
    startLine: line,
    endLine: line,
    startColumn: column,
    endColumn: column + anchor.length,
    quote: anchor,
    digest: file.digest,
  };
}, Effect.mapError(citationError));
