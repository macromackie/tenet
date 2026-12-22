import { Schema as S } from "effect";
import { Digest, fingerprint } from "../../snapshot/index.ts";
import { Location } from "../../tools/index.ts";
import { redact } from "./review-errors.ts";

export const Range = S.Struct({
  location: Location,
  source: Digest,
  startByte: S.Natural,
  text: S.String,
  match: S.optionalKey(Location),
});
export type Range = typeof Range.Type;
export type Source = {
  size: number;
  text: string;
  offsets: number[];
  bytes: number[];
  unsafe: Set<number>;
};
export function lines(text: string): Source {
  const safe = redact(text);
  const offsets = [0],
    bytes = [0];
  const unsafe = new Set<number>();
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) {
    const prior = offsets.at(-1) ?? 0;
    bytes.push((bytes.at(-1) ?? 0) + Buffer.byteLength(text.slice(prior, i + 1)));
    offsets.push(i + 1);
  }
  if (safe !== text) {
    const scrubbed = safe.split("\n");
    for (const [i, line] of text.split("\n").entries()) {
      if (line !== scrubbed[i] || scrubbed.length !== offsets.length) unsafe.add(i + 1);
    }
  }
  return { text, size: Buffer.byteLength(text), offsets, bytes, unsafe };
}
function position(offsets: number[], at: number) {
  let low = 0,
    high = offsets.length;
  while (low + 1 < high) {
    const mid = (low + high) >>> 1;
    if ((offsets[mid] ?? Infinity) <= at) low = mid;
    else high = mid;
  }
  return { line: low + 1, column: at - (offsets[low] ?? 0) + 1 };
}
export function location(path: string, source: Source, start: number, end: number): Location {
  const { line, column } = position(source.offsets, start);
  const last = position(source.offsets, end);
  return { path, line, column, endLine: last.line, endColumn: last.column };
}
export function selectLines(
  data: Source,
  path: string,
  source: Digest,
  start: number,
  end: number,
) {
  const ranges: Range[] = [];
  const gaps: string[] = [];
  let first = start;
  function append(last: number) {
    const a = data.offsets[first - 1],
      b = data.offsets[last];
    if (a === undefined || first > last) return;
    const stop = b === undefined ? data.text.length : b - 1;
    if (stop > a)
      ranges.push({
        source,
        startByte: data.bytes[first - 1] ?? 0,
        text: data.text.slice(a, stop),
        location: location(path, data, a, stop),
      });
  }
  for (const n of data.unsafe) {
    if (n < start || n > end) continue;
    append(n - 1);
    gaps.push("Sensitive line withheld at " + n);
    first = n + 1;
  }
  append(end);
  if (!ranges.length && !gaps.length) gaps.push("Empty range");
  return { ranges, gaps };
}
export function boundary(text: string, offset: number) {
  return (
    Number.isSafeInteger(offset) &&
    offset >= 0 &&
    offset <= text.length &&
    !/[\uDC00-\uDFFF]/u.test(text.charAt(offset))
  );
}
function point(base: Location, text: string, offset: number) {
  const prefix = text.slice(0, offset);
  const last = prefix.lastIndexOf("\n");
  return {
    line: base.line + prefix.split("\n").length - 1,
    column: last === -1 ? base.column + offset : offset - last,
  };
}
export function portion(range: Range, start: number, end: number) {
  const { text, location: base } = range;
  if (!boundary(text, start) || !boundary(text, end) || start >= end) return;
  const begin = point(base, text, start);
  const finish = point(base, text, end);
  const location = { ...base, ...begin, endLine: finish.line, endColumn: finish.column };
  return {
    ...range,
    location,
    startByte: range.startByte + Buffer.byteLength(text.slice(0, start)),
    text: text.slice(start, end),
  };
}
export function numbered({ text, location }: Range) {
  return text
    .split("\n")
    .map((line, i) => {
      const col = !i && location.column > 1 ? ":" + location.column : "";
      return String(location.line + i) + col + "|" + line;
    })
    .join("\n");
}
function scalarBytes(scalar: string) {
  const code = scalar.charCodeAt(0);
  if (code >= 32 && code < 128) return code === 34 || code === 92 ? 2 : 1;
  return Buffer.byteLength(JSON.stringify(scalar)) - 2;
}
export function cut(text: string, start: number, budget: number, base?: Location) {
  if (!boundary(text, start)) return start;
  let end = start;
  let line = base ? point(base, text, start).line : 0;
  for (const scalar of text.slice(start)) {
    budget -= scalarBytes(scalar);
    if (base && scalar === "\n") budget -= String(++line).length + 1;
    if (budget < 0) break;
    end += scalar.length;
  }
  return end;
}
export function coverage(item: Range, start: number, end: number) {
  const key = fingerprint([item.source, item.location]);
  const startByte = item.startByte + Buffer.byteLength(item.text.slice(0, start));
  const endByte = startByte + Buffer.byteLength(item.text.slice(start, end));
  return { key, start, end, total: item.text.length, startByte, endByte };
}
