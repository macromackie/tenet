/** Converting a character offset into a 1-based line and column. */
import { countCharacters } from './count-characters.mts';

/** A 1-based line and column pair. */
export type LineColumn = Readonly<{
  column: number;
  line: number;
}>;

/** Input of `findLineColumn`. */
type FindLineColumnInput = Readonly<{ offset: number; text: string }>;

/** Returns the 1-based line and column of `offset` in `text`. */
export function findLineColumn({ offset, text }: FindLineColumnInput): LineColumn {
  const clamped = Math.min(offset, text.length);
  const bounded = Math.max(0, clamped);
  const before = text.slice(0, bounded);
  const parts = before.split('\n');
  const currentLine = parts.at(-1) ?? '';
  const column = countCharacters({ text: currentLine }) + 1;

  return { column, line: parts.length };
}
