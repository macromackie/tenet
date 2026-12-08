/** Slicing text across a half-open range of split lines. */
import type { TextLine } from './split-lines.mts';

/** Input of `sliceLines`. */
type SliceLinesInput = Readonly<{
  from: number;
  lines: readonly TextLine[];
  text: string;
  to: number;
}>;

type ReadLineStartInput = Readonly<{ index: number; lines: readonly TextLine[]; text: string }>;

function readLineStart({ index, lines, text }: ReadLineStartInput): number {
  const found = lines[index];

  if (found === undefined) {
    return text.length;
  }

  return found.start;
}

/** Returns the text from the start of line `from` to the start of line `to`, or the end of `text` if out of range. */
export function sliceLines({ from, lines, text, to }: SliceLinesInput): string {
  const start = readLineStart({ index: from, lines, text });
  const end = readLineStart({ index: to, lines, text });

  return text.slice(start, end);
}
