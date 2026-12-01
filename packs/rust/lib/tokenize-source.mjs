/**
 * A tokenizer for Rust source that knows comments, doc comments, strings, raw strings, byte and
 * C strings, char literals, lifetimes and raw identifiers. It does not parse: each check reads
 * the token list it returns.
 */

/** @typedef {'char' | 'comment' | 'identifier' | 'lifetime' | 'number' | 'punctuator' | 'string'} TokenKind */

/**
 * One token. `doc` is `outer` for `///` and block comments that open with `/**`, `inner` for
 * `//!` and block comments that open with `/*!`, and empty for every other token. `name` is an identifier without its `r#` prefix, and empty otherwise.
 * @typedef {{ readonly doc: '' | 'inner' | 'outer', readonly end: number, readonly kind: TokenKind, readonly name: string, readonly start: number, readonly value: string }} Token
 */

/** @typedef {{ readonly text: string }} TokenizeSourceInput */

const IDENTIFIER = /[\p{XID_Start}_]\p{XID_Continue}*/uy;
const INTEGER = /\d[\d_]*/uy;
const NUMBER =
  /(?:0x[\da-fA-F_]+|0o[0-7_]+|0b[01_]+|\d[\d_]*(?:\.(?![.\p{XID_Start}_])[\d_]*)?(?:[eE][+-]?[\d_]+)?)(?:[a-zA-Z_]\w*)?/uy;

const PUNCTUATOR =
  /(?:<<=|>>=|\.\.\.|\.\.=|::|->|=>|==|!=|<=|>=|&&|\|\||\+=|-=|\*=|\/=|%=|\^=|&=|\|=|<<|>>|\.\.|[#$?@~;,.:(){}[\]<>=!+\-*/%^&|])/uy;

const SPACE = /[\s﻿]+/uy;
const RAW_STRING = /(?:r|br|cr)(#*)"/uy;
const PREFIXED_STRING = /[bc]"/uy;

/** A scan failure: the source is not valid Rust, so no check can decide it. */
export class SourceError extends Error {
  /** @param {{ message: string, offset: number }} input */
  constructor({ message, offset }) {
    super(message);

    this.offset = offset;
  }
}

/**
 * Split Rust source into tokens, comments included.
 * @param {TokenizeSourceInput} input The source text.
 * @returns {readonly Token[]} The tokens in source order.
 */
export function tokenizeSource({ text }) {
  /** @type {Token[]} */
  const tokens = [];
  let position = 0;

  if (text.startsWith('#!') && !/^#!\s*\[/u.test(text)) {
    const newline = text.indexOf('\n');

    position = push({ end: newline === -1 ? text.length : newline, kind: 'comment', position: 0, text, tokens });
  }

  while (position < text.length) {
    position = scanStep({ position, text, tokens });
  }

  return tokens;
}

/**
 * Scan the token at `position` and return where the next one starts.
 * @param {{ position: number, text: string, tokens: Token[] }} input
 * @returns {number}
 */
function scanStep({ position, text, tokens }) {
  SPACE.lastIndex = position;

  if (SPACE.test(text)) {
    return SPACE.lastIndex;
  }

  const pair = text.slice(position, position + 2);

  if (pair === '//' || pair === '/*') {
    return push({ end: scanComment({ position, text }), kind: 'comment', position, text, tokens });
  }

  RAW_STRING.lastIndex = position;
  const raw = RAW_STRING.exec(text);

  if (raw !== null) {
    return push({ end: scanRawString({ hashes: raw[1] ?? '', position, start: RAW_STRING.lastIndex, text }), kind: 'string', position, text, tokens });
  }

  PREFIXED_STRING.lastIndex = position;

  if (text[position] === '"' || PREFIXED_STRING.test(text)) {
    return push({ end: scanQuoted({ position: text.indexOf('"', position), quote: '"', text }), kind: 'string', position, text, tokens });
  }

  if (text[position] === "'" || pair === "b'") {
    return scanQuote({ position, text, tokens });
  }

  return scanWord({ position, text, tokens });
}

/**
 * Scan an identifier, a raw identifier, a number or a punctuator.
 * @param {{ position: number, text: string, tokens: Token[] }} input
 * @returns {number}
 */
function scanWord({ position, text, tokens }) {
  if (text.startsWith('r#', position)) {
    IDENTIFIER.lastIndex = position + 2;

    if (IDENTIFIER.test(text)) {
      return push({ end: IDENTIFIER.lastIndex, kind: 'identifier', position, text, tokens });
    }
  }

  const afterDot = tokens.at(-1)?.value === '.';

  for (const [pattern, kind] of /** @type {const} */ ([[afterDot ? INTEGER : NUMBER, 'number'], [IDENTIFIER, 'identifier'], [PUNCTUATOR, 'punctuator']])) {
    pattern.lastIndex = position;

    if (pattern.test(text)) {
      return push({ end: pattern.lastIndex, kind, position, text, tokens });
    }
  }

  throw new SourceError({ message: `unexpected character ${JSON.stringify(text[position])}`, offset: position });
}

/**
 * Scan a `'` that opens a char literal, a byte literal, a lifetime or a loop label.
 * @param {{ position: number, text: string, tokens: Token[] }} input
 * @returns {number}
 */
function scanQuote({ position, text, tokens }) {
  const quote = text.indexOf("'", position);
  const next = text.codePointAt(quote + 1) ?? 0;
  const width = next > 0xFFFF ? 2 : 1;

  if (text[quote + 1] === '\\' || text[quote + 1 + width] === "'") {
    return push({ end: scanQuoted({ position: quote, quote: "'", text }), kind: 'char', position, text, tokens });
  }

  IDENTIFIER.lastIndex = text.startsWith('r#', quote + 1) ? quote + 3 : quote + 1;

  if (quote === position && IDENTIFIER.test(text)) {
    return push({ end: IDENTIFIER.lastIndex, kind: 'lifetime', position, text, tokens });
  }

  throw new SourceError({ message: 'unterminated char literal', offset: position });
}

/**
 * Add one token and return its end.
 * @param {{ end: number, kind: TokenKind, position: number, text: string, tokens: Token[] }} input
 * @returns {number}
 */
function push({ end, kind, position, text, tokens }) {
  const value = text.slice(position, end);
  const name = kind === 'identifier' ? value.replace(/^r#/u, '') : '';

  tokens.push({ doc: kind === 'comment' ? readDocKind({ value }) : '', end, kind, name, start: position, value });

  return end;
}

/**
 * Whether a comment is an outer or inner doc comment. `////` and `/***` are plain comments.
 * @param {{ value: string }} input
 * @returns {'' | 'inner' | 'outer'}
 */
function readDocKind({ value }) {
  if (value.startsWith('//!') || value.startsWith('/*!')) {
    return 'inner';
  }

  const outerLine = value.startsWith('///') && !value.startsWith('////');
  const outerBlock = value.startsWith('/**') && !value.startsWith('/***') && value !== '/**/';

  return outerLine || outerBlock ? 'outer' : '';
}

/**
 * The end of a comment that starts at `position`. Block comments nest.
 * @param {{ position: number, text: string }} input
 * @returns {number}
 */
function scanComment({ position, text }) {
  if (text[position + 1] === '/') {
    const newline = text.indexOf('\n', position);

    return newline === -1 ? text.length : newline;
  }

  let depth = 0;
  let index = position;

  while (index < text.length) {
    const pair = text.slice(index, index + 2);

    if (pair === '/*' || pair === '*/') {
      depth += pair === '/*' ? 1 : -1;
      index += 2;

      if (depth === 0) {
        return index;
      }
    } else {
      index += 1;
    }
  }

  throw new SourceError({ message: 'unterminated block comment', offset: position });
}

/**
 * The end of a quoted string or char whose opening quote is at `position`. Escapes are skipped,
 * and a string may span lines.
 * @param {{ position: number, quote: string, text: string }} input
 * @returns {number}
 */
function scanQuoted({ position, quote, text }) {
  let index = position + 1;

  while (index < text.length && text[index] !== quote) {
    if (quote === "'" && text[index] === '\n') {
      break;
    }

    index += text[index] === '\\' ? 2 : 1;
  }

  if (text[index] !== quote) {
    throw new SourceError({ message: `unterminated ${quote === '"' ? 'string' : 'char'} literal`, offset: position });
  }

  return index + 1;
}

/**
 * The end of a raw string such as `r#"…"#`, whose body starts at `start`.
 * @param {{ hashes: string, position: number, start: number, text: string }} input
 * @returns {number}
 */
function scanRawString({ hashes, position, start, text }) {
  const close = text.indexOf(`"${hashes}`, start);

  if (close === -1) {
    throw new SourceError({ message: 'unterminated raw string literal', offset: position });
  }

  return close + 1 + hashes.length;
}
