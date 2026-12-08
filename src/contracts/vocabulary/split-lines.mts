/** Splitting text into 1-based lines with their starting character offsets. */

/** One line of a text. `start` is the character offset where it starts, `number` is 1-based, and `text` has no CR/LF. */
export type TextLine = Readonly<{
  number: number;
  start: number;
  text: string;
}>;

/** Input of `splitLines`. */
type SplitLinesInput = Readonly<{ text: string }>;

type ReadLineEndInput = Readonly<{ start: number; text: string }>;
type StripLineBreakInput = Readonly<{ raw: string }>;

function readLineEnd({ start, text }: ReadLineEndInput): number {
  const breakAt = text.indexOf('\n', start);

  if (breakAt === -1) {
    return text.length;
  }

  return breakAt + 1;
}

function stripLineBreak({ raw }: StripLineBreakInput): string {
  const withoutLf = raw.replace(/\n$/v, '');

  return withoutLf.replace(/\r$/v, '');
}

/** Splits a text into its lines while keeping each line's start offset and 1-based line number. */
export function splitLines({ text }: SplitLinesInput): readonly TextLine[] {
  const lines: TextLine[] = [];
  let start = 0;

  while (start < text.length) {
    const end = readLineEnd({ start, text });
    const raw = text.slice(start, end);
    const lineText = stripLineBreak({ raw });

    lines.push({ number: lines.length + 1, start, text: lineText });

    start = end;
  }

  return lines;
}
