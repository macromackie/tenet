import { Schema } from "effect";
import { Location } from "../../tools/index.ts";

export const utf8 = new TextDecoder("utf8", { ignoreBOM: true });
const location = Schema.is(Location);
export function indexSource(raw: Uint8Array) {
  const text = utf8.decode(raw);
  const encoded = Buffer.from(text);
  const valid = encoded.equals(raw);
  const starts = [0];
  for (let i = text.indexOf("\n"); i >= 0; i = text.indexOf("\n", i + 1)) starts.push(i + 1);

  function position(line: number, column: number) {
    const start = starts[line - 1];
    if (start === undefined) return null;
    const index = start + column - 1;
    const limit = starts[line] ?? text.length + 1;
    return index >= limit || /[\uDC00-\uDFFF]/u.test(text.charAt(index)) ? null : index;
  }
  const byteStarts = [0];
  function byteOffset(line: number, index: number) {
    if (encoded.length === text.length) return index;
    while (byteStarts.length < line) byteStarts.push(encoded.indexOf("\n", byteStarts.at(-1)) + 1);
    return (byteStarts[line - 1] ?? 0) + Buffer.byteLength(text.slice(starts[line - 1], index));
  }
  function span(loc: Location, anchor: string, startByte?: number, endByte?: number) {
    if (!valid || !location(loc) || !anchor.length) return false;
    const start = position(loc.line, loc.column);
    const end = position(loc.endLine, loc.endColumn);
    if (start === null || end === null || text.slice(start, end) !== anchor) return false;
    return (
      (startByte === undefined || byteOffset(loc.line, start) === startByte) &&
      (endByte === undefined || byteOffset(loc.endLine, end) === endByte)
    );
  }
  return { text, size: raw.length, position, span };
}
export type Source = ReturnType<typeof indexSource>;
export function validateSpan(raw: Uint8Array, ...range: Parameters<Source["span"]>) {
  return indexSource(raw).span(...range);
}
validateSpan.index = indexSource;
