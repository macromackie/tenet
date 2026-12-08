/** The step of a walk to the next character. */
import type { CodeChar, Move } from './types.mts';

/** Input of `advanceChar`: the code character the walk is at. */
type AdvanceCharInput = CodeChar;

/** Input of `readAfter`. */
type ReadAfterInput = Omit<CodeChar, 'index'>;

const SPACE = /\s/v;

/** The last code character after `char`: unchanged by white space. */
function readAfter({ after, char }: ReadAfterInput): string {
  if (SPACE.test(char)) {
    return after;
  }

  return char;
}

/** The step to the next character. */
export function advanceChar({ after, char, index }: AdvanceCharInput): Move {
  const next = readAfter({ after, char });

  return { after: next, index: index + 1, kind: 'next' };
}
