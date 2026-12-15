import { posix } from "node:path";
import { Effect, Schema } from "effect";
import { frontmatter } from "./frontmatter.ts";
import { ContractParseError, type ContractValidationError, invalid } from "./errors.ts";
import { type Clause, Contract, ContractPath } from "./policy.ts";
import { decode, Relative, unique } from "./validate.ts";

const reference = Effect.fnUntraced(function* (path: string, target: string) {
  const match = /^([^#]*CONTRACT\.md)#([a-z0-9][a-z0-9-]*)$/u.exec(target);
  if (!match?.[1] || posix.isAbsolute(match[1]))
    return yield* invalid(`Invalid Implements link ${target}`);
  const file = yield* decode(Relative, posix.join(posix.dirname(path), match[1]));
  return file + "#" + match[2];
});

const links = Effect.fnUntraced(function* (path: string, line: string) {
  const parents: string[] = [];
  const prose = line.replace(/`[^`]*`/gu, "");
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

type Section = { anchor: string; lines: string[]; parents: string[] };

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

const heading = Effect.fnUntraced(function* (
  line: string,
): Effect.fn.Return<Section, ContractValidationError> {
  const match = /^ {0,3}##\s+(.+?)\s+\{#([a-z0-9][a-z0-9-]*)\}\s*$/u.exec(line);
  if (!match?.[1]?.trim() || !match[2])
    return yield* invalid(`Expected a stable clause anchor in ${line}`);
  return { anchor: match[2], lines: [match[1]], parents: [] };
});

const sections = Effect.fnUntraced(function* (path: string, body: string) {
  const result: Section[] = [];
  const seen = new Set<string>();
  for (const { line, code } of markdown(body)) {
    if (!code && /^ {0,3}##(?:\s|$)/u.test(line)) {
      const section = yield* heading(line);
      yield* unique(seen, section.anchor, "clause anchor");
      result.push(section);
    } else {
      const section = result.at(-1);
      section?.lines.push(line);
      if (!code && section && line.includes("Implements"))
        section.parents.push(...(yield* links(path, line)));
    }
  }
  if (!result.length) return yield* invalid("Expected at least one anchored clause");
  return result;
});

export function scopeRoot(file: string) {
  const parts = file.split("/");
  return parts.slice(0, parts.lastIndexOf(".contracts")).join("/");
}

export const document = Effect.fnUntraced(function* (source: string) {
  const normalized = (yield* decode(Schema.String, source)).replaceAll("\r\n", "\n");
  const match = /^---[ \t]*\n([\s\S]*?)\n---[ \t]*(?:\n|$)/u.exec(normalized);
  if (!match?.[1]) return yield* invalid("Missing YAML frontmatter");
  return { header: match[1], body: normalized.slice(match[0].length) };
});

const parse = Effect.fnUntraced(function* (path: string, source: string) {
  const file = yield* decode(ContractPath, path);
  const root = scopeRoot(file);
  const { header, body } = yield* document(source);
  const { checks, replaces, ...metadata } = yield* frontmatter(header);
  const clauses: Clause[] = [];
  for (const { anchor, lines, parents } of yield* sections(file, body)) {
    clauses.push({
      id: metadata.id + "#" + anchor,
      text: lines.join("\n").trim(),
      parents,
      replaces: [...(replaces.get(anchor) ?? [])].sort(),
      command: checks.get(anchor) ?? null,
    });
    checks.delete(anchor);
    replaces.delete(anchor);
  }
  yield* requireBound(checks, "checks");
  yield* requireBound(replaces, "replaces");
  return yield* decode(Contract, { ...metadata, path: file, root, clauses });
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
