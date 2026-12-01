/** Scan the literals whose end a tokenizer finds by reading text: comments, strings and regular expressions. */

/** An identifier, as a sticky pattern. Regular expression flags are read with it. */
export const IDENTIFIER = /#?[$_\p{ID_Start}][$‌‍\p{ID_Continue}]*/uy;

/** A scan failure: the source is not valid TypeScript, so no check can decide it. */
export class SourceError extends Error {
  /** @param {{ message: string, offset: number }} input */
  constructor({ message, offset }) {
    super(message);

    this.offset = offset;
  }
}

/**
 * The end of a comment that starts at `position`.
 * @param {{ position: number, text: string }} input
 * @returns {number}
 */
export function scanComment({ position, text }) {
  if (text[position + 1] === '/') {
    const newline = text.indexOf('\n', position);

    return newline === -1 ? text.length : newline;
  }

  const close = text.indexOf('*/', position + 2);

  if (close === -1) {
    throw new SourceError({ message: 'unterminated block comment', offset: position });
  }

  return close + 2;
}

/**
 * The end of a quoted string that starts at `position`.
 * @param {{ position: number, text: string }} input
 * @returns {number}
 */
export function scanString({ position, text }) {
  const quote = text[position];
  let index = position + 1;

  while (index < text.length && text[index] !== quote && text[index] !== '\n') {
    index += text[index] === '\\' ? 2 : 1;
  }

  if (text[index] !== quote) {
    throw new SourceError({ message: 'unterminated string literal', offset: position });
  }

  return index + 1;
}

/**
 * The end of a regular expression literal, flags included, that starts at `position`.
 * @param {{ position: number, text: string }} input
 * @returns {number}
 */
export function scanRegex({ position, text }) {
  let index = position + 1;
  let inClass = false;

  while (index < text.length && text[index] !== '\n') {
    const character = text[index];

    if (character === '\\') {
      index += 2;
      continue;
    }

    if (character === '/' && !inClass) {
      IDENTIFIER.lastIndex = index + 1;

      return IDENTIFIER.test(text) ? IDENTIFIER.lastIndex : index + 1;
    }

    inClass = (inClass || character === '[') && character !== ']';
    index += 1;
  }

  throw new SourceError({ message: 'unterminated regular expression', offset: position });
}
