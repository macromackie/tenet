import { hashBytes } from "../../snapshot/index.ts";
import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { frontmatter } from "./frontmatter.ts";
import { ContractParseError, invalid } from "./errors.ts";
import { type Range, type Section, type Clause, Contract, ContractPath } from "./policy-schema.ts";
import { decode, Relative, unique } from "./policy-values.ts";

const reference = Effect.fnUntraced(function* (path: string, target: string) {
  const match = /^([^#]*CONTRACT\.md)#([a-z0-9][a-z0-9-]*)$/u.exec(target);
  if (!match?.[1] || posix.isAbsolute(match[1]))
    return yield* invalid(`Invalid Implements link ${target}`);
  const file = yield* decode(Relative, posix.join(posix.dirname(path), match[1]));
  return file + "#" + match[2];
});

const links = Effect.fnUntraced(function* (path: string, line: string) {
  const parents: string[] = [];
  const prose = line.replace(/(?<!\x60)(\x60+)(?!\x60).*?(?<!\x60)\1(?!\x60)/gu, "");
  const link = /\[[^\]]+\]\(([^)]+)\)/uy;
  const separator = /\s*[,;]?\s*(?:and\s+)?(?=\[)/uy;
  for (const start of prose.matchAll(/\bImplements\s+(?=\[)/gu)) {
    link.lastIndex = start.index + start[0].length;
    while (true) {
      const target = link.exec(prose)?.[1];
      if (!target) return yield* invalid(`Invalid Implements link in ${line}`);
      parents.push(yield* reference(path, target));
      separator.lastIndex = link.lastIndex;
      if (!separator.test(prose)) break;
      link.lastIndex = separator.lastIndex;
    }
  }
  return parents;
});

export function* markdown(body: string) {
  let fence = "";
  for (const line of body.split("\n")) {
    const marker = /^ {0,3}(`{3,}|~{3,})/u.exec(line)?.[1];
    yield { line, code: Boolean(fence || marker) };
    if (!marker) continue;
    if (!fence) fence = marker;
    else if (marker.startsWith(fence) && line.trim() === marker) fence = "";
  }
}

export function scopeRoot(file: string) {
  const parts = file.split("/");
  return parts.slice(0, parts.lastIndexOf(".contracts")).join("/");
}

export function splitDocument(source: string) {
  const normalized = source.replace(/^\uFEFF/u, "").replaceAll(/\r\n?/gu, "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/u.exec(normalized);
  if (!match?.[1]) return null;
  return { header: match[1], body: normalized.slice(match[0].length) };
}

export const document = Effect.fnUntraced(function* (source: string) {
  const parts = splitDocument(yield* decode(Schema.String, source));
  if (!parts) return yield* invalid("Missing YAML frontmatter");
  return parts;
});

const parse = Effect.fnUntraced(function* (path: string, source: string) {
  const file = yield* decode(ContractPath, path);
  const root = scopeRoot(file);
  const sourceHash = hashBytes(new TextEncoder().encode(source));
  const { header, body } = yield* document(source);
  const { checks, scopes, replaces, ...metadata } = yield* frontmatter(header);
  const clauses: Clause[] = [];
  const { anchors, shared, sections, inherited } = yield* scan(file, source, header, body);
  for (const { anchor, lines, parents, range } of anchors) {
    const scope = scopes.get(anchor);
    clauses.push({
      ...(scope ? { scope } : {}),
      id: metadata.id + "#" + anchor,
      text: lines.join("\n").trim(),
      parents: [...new Set([...inherited, ...parents])].sort(),
      range,
      replaces: [...(replaces.get(anchor) ?? [])].sort(),
      command: checks.get(anchor) ?? null,
    });
    scopes.delete(anchor);
    checks.delete(anchor);
    replaces.delete(anchor);
  }
  yield* requireBound(scopes, "scopes");
  yield* requireBound(checks, "checks");
  yield* requireBound(replaces, "replaces");
  return yield* decode(Contract, {
    ...metadata,
    path: file,
    root,
    clauses,
    sourceHash,
    source,
    shared,
    sections,
  });
});

export const parseContract = Effect.fn("tenet.contracts.parseContract")(function* (
  path: string,
  source: string,
) {
  return yield* parse(path, source).pipe(
    Effect.mapError(
      (cause) =>
        new ContractParseError({
          path,
          message: "Invalid contract " + path + ": " + cause.message,
          cause,
        }),
    ),
  );
});

function requireBound(unbound: ReadonlyMap<string, unknown>, field: string) {
  if (!unbound.size) return Effect.void;
  return invalid("Unknown " + field + " anchor " + [...unbound.keys()].join(", "));
}

type Anchor = { anchor: string; lines: string[]; parents: string[]; range: Range };
function offsets(source: string) {
  const bytes = [0];
  const encoder = new TextEncoder();
  for (const raw of source.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/gu) ?? []) {
    bytes.push((bytes.at(-1) ?? 0) + encoder.encode(raw).length);
  }
  return (start: number, end: number): Range => ({
    startByte: bytes[start] ?? 0,
    endByte: bytes[end] ?? 0,
    startLine: start + 1,
    endLine: end,
  });
}

function outline(source: string, header: string, body: string) {
  const range = offsets(source);
  const start = header.split("\n").length + 2;
  const lines = [...markdown(body)];
  if (body.endsWith("\n")) lines.pop();
  const sections: Section[] = [],
    shared: Range[] = [];
  const headings = lines.flatMap(({ code, line }, i) =>
    !code && /^ {0,3}#{1,6}(?:\s|$)/u.test(line) ? [i] : [],
  );
  for (const [k, i] of headings.entries()) {
    const title = /^ {0,3}#\s/u.test(lines[i]?.line ?? "");
    sections.push({
      kind: title ? "title" : "section",
      range: range(start + i, start + (title ? i + 1 : (headings[k + 1] ?? lines.length))),
    });
  }
  return {
    lines,
    sections,
    shared,
    span: (i: number, end: number) => range(start + i, start + end),
  };
}

const heading = Effect.fnUntraced(function* (line: string, required: boolean) {
  const match = /^ {0,3}##\s+(.+?)\s+\{#([a-z0-9][a-z0-9-]*)\}\s*$/u.exec(line);
  if (match?.[1]?.trim() && match[2] && !match[1].includes("{#"))
    return { title: match[1], anchor: match[2] };
  if (required || /\{\s*#|#[\w-]+\}/u.test(line))
    return yield* invalid("Expected a stable clause anchor in " + line);
  return null;
});

const scan = Effect.fnUntraced(function* (
  file: string,
  source: string,
  header: string,
  body: string,
) {
  const { lines, span, sections, shared } = outline(source, header, body);
  const anchors: Anchor[] = [],
    inherited: string[] = [];
  const seen = new Set<string>();
  let start = 0;
  for (const [i, { line, code }] of lines.entries()) {
    const last = anchors.at(-1);
    const h2 = !code && /^ {0,3}##(?:\s|$)/u.test(line);
    const h = h2 ? yield* heading(line, !!last) : null;
    if (h) {
      yield* unique(seen, h.anchor, "clause anchor");
      if (last) last.range = span(start, i);
      anchors.push({
        anchor: h.anchor,
        lines: [h.title],
        parents: [],
        range: span(i, lines.length),
      });
      start = i;
    } else if (last) last.lines.push(line);
    else preserve(shared, span(i, i + 1), line, code, h2);
    if (!code)
      yield* references(file, line, span(i, i + 1), sections, parentList(anchors, inherited));
  }
  if (!anchors.length) return yield* invalid("Expected at least one anchored clause");
  sections.sort((a, b) => a.range.startByte - b.range.startByte);
  return { anchors, sections, shared, inherited };
});

function preserve(shared: Range[], next: Range, line: string, code: boolean, h2: boolean) {
  if (!line.trim() || (!code && /^ {0,3}#\s/u.test(line))) return;
  const prior = shared.at(-1);
  if (!h2 && prior && prior.endLine + 1 === next.startLine)
    shared[shared.length - 1] = { ...prior, endByte: next.endByte, endLine: next.endLine };
  else shared.push(next);
}

const references = Effect.fnUntraced(function* (
  file: string,
  line: string,
  range: Range,
  sections: Section[],
  inherited: string[],
) {
  const parents = yield* links(file, line);
  if (parents.length || /\b(?:Enforcement|Enforced by|Checked by)\b/iu.test(line))
    sections.push({ kind: "reference", range });
  inherited.push(...parents);
});

function parentList(anchors: Anchor[], inherited: string[]) {
  return anchors.at(-1)?.parents ?? inherited;
}
