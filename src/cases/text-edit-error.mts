import { Data } from 'effect';

/** The replacement fields of one edit, without its path. */
export type TextEdit = Readonly<{
  find: string;
  line?: number;
  occurrence?: number;
  replace: string;
}>;

/** One candidate match. `line` is 1-based. */
export type MatchSpan = Readonly<{
  end: number;
  line: number;
  start: number;
}>;

/** A failure of one edit on one text, before the caller adds its index and path. */
export class TextEditError extends Data.TaggedError('TextEditError')<{
  readonly message: string;
}> {}
