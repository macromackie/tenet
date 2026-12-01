/** Scan Python string literals: every prefix, triple quotes, and f-string replacement fields. */
import { SourceError } from './source-error.mjs';

const STRING_START = /([a-zA-Z]{0,2})('''|"""|'|")/uy;
const NAME = /[\p{ID_Start}_][\p{ID_Continue}]*/uy;
const NAMED_ESCAPE = /N\{[^}]*\}/uy;
const PREFIXES = new Set(['', 'b', 'br', 'f', 'fr', 'r', 'rb', 'rf', 'rt', 't', 'tr', 'u']);
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);

/**
 * The prefix, quote and body start of a string literal at `position`, if one starts there.
 * @param {{ position: number, text: string }} input
 * @returns {{ body: number, prefix: string, quote: string } | undefined}
 */
export function matchStringStart({ position, text }) {
  STRING_START.lastIndex = position;
  const found = STRING_START.exec(text);
  const prefix = found?.[1]?.toLowerCase() ?? '';
  const quote = found?.[2] ?? '';

  if (found === null || !PREFIXES.has(prefix)) {
    return;
  }

  return { body: STRING_START.lastIndex, prefix, quote };
}

/**
 * The end of a string literal whose body starts at `body`. A backslash escapes the next character
 * for scanning, raw or not, except a brace in an f-string or t-string: there `{` opens a
 * replacement field even after a backslash, as in `rf'\{{'`, and only the named escape
 * `\N{...}` of a string that is not raw holds braces.
 * @param {{ body: number, prefix: string, quote: string, text: string }} input
 * @returns {number}
 */
export function scanStringBody({ body, prefix, quote, text }) {
  const formatted = prefix.includes('f') || prefix.includes('t');
  let index = body;

  while (index < text.length) {
    const character = text[index];

    if (text.startsWith(quote, index)) {
      return index + quote.length;
    }

    if (character === '\\') {
      index = skipEscape({ formatted, index, raw: prefix.includes('r'), text });
    } else if ((character === '\n' || character === '\r') && quote.length === 1) {
      break;
    } else if (formatted && character === '{' && text[index + 1] !== '{') {
      index = scanField({ position: index + 1, quote, text });
    } else {
      index += formatted && (character === '{' || character === '}') && text[index + 1] === character ? 2 : 1;
    }
  }

  throw new SourceError({ message: 'unterminated string literal', offset: body });
}

/**
 * The index after the escape whose backslash is at `index`.
 * @param {{ formatted: boolean, index: number, raw: boolean, text: string }} input
 * @returns {number}
 */
function skipEscape({ formatted, index, raw, text }) {
  const next = text[index + 1] ?? '';

  if (formatted && !raw && next === 'N') {
    NAMED_ESCAPE.lastIndex = index + 1;

    return NAMED_ESCAPE.test(text) ? NAMED_ESCAPE.lastIndex : index + 2;
  }

  return formatted && (next === '{' || next === '}') ? index + 1 : index + 2;
}

/**
 * The end of an f-string replacement field whose expression starts at `position`: past its
 * closing `}`, with nested strings, brackets and a format spec with its own fields.
 * @param {{ position: number, quote: string, text: string }} input
 * @returns {number}
 */
function scanField({ position, quote, text }) {
  let depth = 0;
  let index = position;

  while (index < text.length) {
    const character = text[index] ?? '';
    const nested = matchStringStart({ position: index, text });

    NAME.lastIndex = index;

    if (nested !== undefined) {
      index = scanStringBody({ ...nested, text });
    } else if (NAME.test(text)) {
      index = NAME.lastIndex;
    } else if (character === '}' && depth === 0) {
      return index + 1;
    } else if (character === ':' && depth === 0) {
      return scanSpec({ position: index + 1, quote, text });
    } else {
      depth += OPENERS.has(character) ? 1 : 0;
      depth -= CLOSERS.has(character) ? 1 : 0;
      index += character === '\\' ? 2 : 1;
    }
  }

  throw new SourceError({ message: 'unterminated f-string replacement field', offset: position });
}

/**
 * The end of a format spec that starts at `position`: past the `}` that closes its field.
 * @param {{ position: number, quote: string, text: string }} input
 * @returns {number}
 */
function scanSpec({ position, quote, text }) {
  let index = position;

  while (index < text.length && !text.startsWith(quote, index)) {
    if (text[index] === '}') {
      return index + 1;
    }

    index = text[index] === '{' ? scanField({ position: index + 1, quote, text }) : index + 1;
  }

  throw new SourceError({ message: 'unterminated f-string format spec', offset: position });
}
