/**
 * A tokenizer for Python source, after the rules of the language reference. It knows every
 * string prefix, triple quotes, f-strings with nested quotes and format specs, comments,
 * explicit and implicit line joining, and indentation. It does not parse: the statement
 * reader and each check read the token list it returns.
 */

import { matchStringStart, scanStringBody } from './scan-string.mjs';
import { SourceError } from './source-error.mjs';

export { SourceError } from './source-error.mjs';

/** @typedef {'comment' | 'dedent' | 'indent' | 'name' | 'newline' | 'number' | 'operator' | 'string'} TokenKind */

/**
 * One token. `line` and `column` are 1-based and name where it starts, and `endLine` the line
 * of its last character. A string token also has `prefix`, its lower-case prefix letters, and
 * `quote`, its opening quote. `newline` ends a logical line; `indent` and `dedent` are empty.
 * @typedef {{ readonly column: number, readonly end: number, readonly endLine: number, readonly kind: TokenKind, readonly line: number, readonly prefix?: string, readonly quote?: string, readonly start: number, readonly value: string }} Token
 */

/** @typedef {{ readonly text: string }} TokenizeSourceInput */

const NAME = /[\p{ID_Start}_][\p{ID_Continue}]*/uy;
const NUMBER = /(?:0[xX](?:_?[\da-fA-F])+|0[oO](?:_?[0-7])+|0[bB](?:_?[01])+|(?:\d(?:_?\d)*(?:\.(?:\d(?:_?\d)*)?)?|\.\d(?:_?\d)*)(?:[eE][+-]?\d(?:_?\d)*)?[jJ]?)/uy;
const OPERATOR = /(?:\*\*=|\/\/=|>>=|<<=|\.\.\.|->|:=|!=|==|<=|>=|\*\*|\/\/|<<|>>|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|@=|[()[\]{}:,;.@=+\-*/%&|^~<>!])/uy;
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);
const TAB_STOP = 8;

/**
 * @typedef {{ atLineStart: boolean, depth: number, readonly indents: number[], lineHasCode: boolean, readonly lines: readonly number[], readonly text: string, readonly tokens: Token[] }} ScanState
 */

/**
 * Split Python source into tokens, comments included.
 * @param {TokenizeSourceInput} input The source text.
 * @returns {readonly Token[]} The tokens in source order.
 */
export function tokenizeSource({ text }) {
  const state = { atLineStart: true, depth: 0, indents: [0], lineHasCode: false, lines: indexLineStarts({ text }), text, tokens: [] };
  let position = text.startsWith('﻿') ? 1 : 0;

  while (position < text.length) {
    position = state.atLineStart && state.depth === 0 ? scanIndent({ position, state }) : scanStep({ position, state });
  }

  if (state.lineHasCode) {
    push({ end: text.length, kind: 'newline', position: text.length, state });
  }

  while (state.indents.length > 1) {
    state.indents.pop();
    push({ end: text.length, kind: 'dedent', position: text.length, state });
  }

  return state.tokens;
}

/**
 * The offset where each line starts.
 * @param {{ text: string }} input
 * @returns {readonly number[]}
 */
function indexLineStarts({ text }) {
  const starts = [0];

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      starts.push(index + 1);
    }
  }

  return starts;
}

/**
 * The 1-based line that holds an offset, by binary search over the line starts.
 * @param {{ lines: readonly number[], offset: number }} input
 * @returns {number}
 */
function lineOf({ lines, offset }) {
  let low = 0;
  let high = lines.length - 1;

  while (low < high) {
    const middle = Math.ceil((low + high) / 2);

    if ((lines[middle] ?? 0) <= offset) {
      low = middle;
    } else {
      high = middle - 1;
    }
  }

  return low + 1;
}

/**
 * Add one token and return its end.
 * @param {{ end: number, extra?: { prefix: string, quote: string }, kind: TokenKind, position: number, state: ScanState }} input
 * @returns {number}
 */
function push({ end, extra, kind, position, state }) {
  const line = lineOf({ lines: state.lines, offset: position });
  const endLine = lineOf({ lines: state.lines, offset: Math.max(position, end - 1) });
  const column = position - (state.lines[line - 1] ?? 0) + 1;

  state.tokens.push({ column, end, endLine, kind, line, start: position, value: state.text.slice(position, end), ...extra });

  if (kind !== 'comment' && kind !== 'newline' && kind !== 'indent' && kind !== 'dedent') {
    state.lineHasCode = true;
  }

  return end;
}

/**
 * Measure the indentation at the start of a physical line. A line with only space or a comment
 * is blank and changes nothing; otherwise emit the indent or dedents its column asks for.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanIndent({ position, state }) {
  const { indents, text } = state;
  let index = position;
  let column = 0;

  while (index < text.length && ' \t\f'.includes(text[index] ?? '')) {
    column = text[index] === '\t' ? (Math.floor(column / TAB_STOP) + 1) * TAB_STOP : column + 1;
    column = text[index] === '\f' ? 0 : column;
    index += 1;
  }

  state.atLineStart = false;

  if (index >= text.length || '#\r\n'.includes(text[index] ?? '') || text.startsWith('\\\n', index)) {
    return index;
  }

  if (column > (indents.at(-1) ?? 0)) {
    indents.push(column);
    push({ end: index, kind: 'indent', position: index, state });
  }

  while (column < (indents.at(-1) ?? 0)) {
    indents.pop();
    push({ end: index, kind: 'dedent', position: index, state });
  }

  if (column !== indents.at(-1)) {
    throw new SourceError({ message: 'unindent does not match any outer indentation level', offset: index });
  }

  return index;
}

/**
 * Scan the token at `position` into the state and return where the next one starts.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanStep({ position, state }) {
  const { text } = state;
  const character = text[position] ?? '';

  if (' \t\f'.includes(character)) {
    return position + 1;
  }

  if (character === '\n' || character === '\r') {
    return scanLineEnd({ position, state });
  }

  if (character === '#') {
    const newline = text.slice(position).search(/[\r\n]/u);

    return push({ end: newline === -1 ? text.length : position + newline, kind: 'comment', position, state });
  }

  if (character === '\\') {
    const after = text.startsWith('\r\n', position + 1) ? position + 3 : position + 2;

    if (!'\r\n'.includes(text[position + 1] ?? 'x')) {
      throw new SourceError({ message: 'unexpected character after line continuation character', offset: position });
    }

    return after;
  }

  return scanString({ position, state }) ?? scanWord({ position, state });
}

/**
 * End a physical line. Inside brackets, or on a line without code, the newline joins or is
 * blank; otherwise it ends the logical line.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanLineEnd({ position, state }) {
  const end = state.text.startsWith('\r\n', position) ? position + 2 : position + 1;

  if (state.depth > 0) {
    return end;
  }

  if (state.lineHasCode) {
    push({ end, kind: 'newline', position, state });
    state.lineHasCode = false;
  }

  state.atLineStart = true;

  return end;
}

/**
 * Scan a name, number or operator, and keep the bracket depth that line joining needs.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanWord({ position, state }) {
  for (const [pattern, kind] of /** @type {const} */ ([[NUMBER, 'number'], [NAME, 'name'], [OPERATOR, 'operator']])) {
    pattern.lastIndex = position;

    if (pattern.test(state.text) && pattern.lastIndex > position) {
      const value = state.text.slice(position, pattern.lastIndex);

      state.depth += OPENERS.has(value) ? 1 : 0;
      state.depth -= CLOSERS.has(value) && state.depth > 0 ? 1 : 0;

      return push({ end: pattern.lastIndex, kind, position, state });
    }
  }

  throw new SourceError({ message: `unexpected character ${JSON.stringify(state.text[position])}`, offset: position });
}

/**
 * Scan a string literal that starts at `position`, or return undefined when none starts there.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number | undefined}
 */
function scanString({ position, state }) {
  const literal = matchStringStart({ position, text: state.text });

  if (literal === undefined) {
    return;
  }

  const end = scanStringBody({ ...literal, text: state.text });

  return push({ end, extra: { prefix: literal.prefix, quote: literal.quote }, kind: 'string', position, state });
}
