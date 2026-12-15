import { Effect } from "effect";
import { invalid, reviewError } from "./errors.ts";
import * as E from "../evidence/index.ts";
import type { Investigation, Side } from "./boundary.ts";

type FileRequest = { side: Side; path: string; startLine?: number; endLine?: number };
type SearchRequest = { side: Side; term: string };

export const source = Effect.fnUntraced(function* (
  side: Side,
  path: string,
  investigation: Investigation,
) {
  const { get, snapshot } = investigation.reader(side);
  if (path === ".") return null;
  if ((yield* snapshot.file.input(path)) !== path) return yield* invalid("Noncanonical path");
  const entry = yield* get(snapshot.file, path);
  if (!entry) return null;
  if (entry.mode === "symlink") return yield* invalid("Cannot read a symlink");
  const bytes = yield* snapshot.bytes(entry.hash);
  const text = yield* Effect.try({
    try: () => new TextDecoder("utf-8", { fatal: true }).decode(bytes),
    catch: reviewError,
  });
  return { text, digest: E.semanticDigest(text) };
}, Effect.mapError(reviewError));

export const readFile = Effect.fnUntraced(function* (
  request: FileRequest,
  investigation: Investigation,
) {
  const { side, path, startLine = 1 } = request;
  const file = yield* source(side, path, investigation);
  if (!file) return yield* invalid("Missing file");
  const lines = file.text.split(/\r\n?|\n/u);
  if (lines.length > 1 && lines.at(-1) === "") lines.pop();
  const { endLine = Math.min(lines.length, startLine + 199) } = request;
  const numbered = yield* numberedLines(lines, startLine, endLine);
  return { side, path, digest: file.digest, lines: numbered, totalLines: lines.length };
});

const numberedLines = Effect.fnUntraced(function* (
  lines: string[],
  startLine: number,
  endLine: number,
) {
  if (
    !Number.isSafeInteger(startLine) ||
    !Number.isSafeInteger(endLine) ||
    startLine < 1 ||
    startLine > lines.length ||
    endLine < startLine ||
    endLine - startLine >= 200
  )
    return yield* invalid("Invalid line range");
  const clamped = Math.min(endLine, lines.length);
  const numbered = lines
    .slice(startLine - 1, clamped)
    .map((text, i) => ({ line: startLine + i, text }));
  if (JSON.stringify(numbered).length > 65536) return yield* invalid("Read exceeds size limit");
  return numbered;
});

export const search = Effect.fnUntraced(function* (
  { side, term }: SearchRequest,
  investigation: Investigation,
) {
  if (!term.trim()) return yield* invalid("Empty search term");
  const { get, graph } = investigation.reader(side);
  const result = yield* get(graph.search, term);
  yield* investigation.trackSearch(side);
  for (const gap of result.gaps) investigation.gaps.add(gap);
  return result;
}, Effect.mapError(reviewError));
