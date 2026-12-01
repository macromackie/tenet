/**
 * A tokenizer for TypeScript source that knows strings, comments, template literals, regular
 * expressions and, in a `.tsx` file, JSX. It does not parse: each check reads the token list it
 * returns.
 */
import { JSX_KINDS, opensElement, scanElement } from './scan-jsx.mjs';
import { IDENTIFIER, SourceError, scanComment, scanRegex, scanString } from './scan-literals.mjs';

export { SourceError } from './scan-literals.mjs';

/**
 * The kind of a token. JSX has its own kinds: `jsx` for `<`, `</`, `>`, `/>` and `=`, `jsx-tag`
 * for an element name, `jsx-attribute` for an attribute name, `jsx-string` for a quoted
 * attribute value and `jsx-text` for text between tags, trimmed. The braces of a `{...}`
 * expression in JSX are `punctuator` tokens, and the code inside them is tokenized as code.
 * @typedef {'comment' | 'identifier' | 'jsx' | 'jsx-attribute' | 'jsx-string' | 'jsx-tag' | 'jsx-text' | 'number' | 'punctuator' | 'regex' | 'string' | 'template'} TokenKind
 */

/**
 * One token. `blank` is true when type stripping erased it, so it belongs to a type.
 * @typedef {{ readonly blank: boolean, readonly end: number, readonly kind: TokenKind, readonly start: number, readonly value: string }} Token
 */

/** @typedef {{ readonly jsx?: boolean, readonly stripped: string, readonly text: string }} TokenizeSourceInput */

const NUMBER = /(?:0[xXoObB][\da-fA-F_]+|\d[\d_]*\.?[\d_]*(?:[eE][+-]?\d[\d_]*)?|\.\d[\d_]*(?:[eE][+-]?\d[\d_]*)?)n?/uy;

const PUNCTUATOR =
  /(?:>>>=|\.\.\.|===|!==|\*\*=|<<=|>>=|>>>|&&=|\|\|=|\?\?=|=>|==|!=|<=|>=|&&|\|\||\?\?|\?\.(?!\d)|\+\+|--|\+=|-=|\*=|\/=|%=|&=|\|=|\^=|\*\*|<<|>>|[{}()[\];,<>+\-*/%&|^!~?:=.@])/uy;

const SPACE = /[\s﻿]+/uy;

const REGEX_AFTER_WORDS = new Set([
  'await', 'case', 'delete', 'do', 'else', 'extends', 'in', 'instanceof', 'new', 'of', 'return',
  'throw', 'typeof', 'void', 'yield',
]);

const CONTROL_HEADS = new Set(['for', 'if', 'while', 'with']);

/**
 * Split TypeScript source into tokens, comments included. With `jsx`, a `<` where an expression
 * may start opens a JSX element.
 * @param {TokenizeSourceInput} input The source and its type-stripped twin of the same length.
 * @returns {readonly Token[]} The tokens in source order.
 */
export function tokenizeSource({ jsx = false, stripped, text }) {
  return scanSource({ jsx, mask: undefined, stripped, text });
}

/**
 * Tokenize a `.tsx` source before its types are known, and return its mask: the text with each
 * JSX element turned into a plain expression of the same length, ready for the type stripper.
 * Every token's `blank` is false here.
 * @param {{ text: string }} input
 * @returns {{ masked: string, tokens: readonly Token[] }}
 */
export function tokenizeJsx({ text }) {
  const mask = text.split('');
  const tokens = scanSource({ jsx: true, mask, stripped: text, text });

  return { masked: mask.join(''), tokens };
}

/**
 * Run the scanner over the whole text.
 * @param {{ jsx: boolean, mask: string[] | undefined, stripped: string, text: string }} input
 * @returns {readonly Token[]}
 */
function scanSource({ jsx, mask, stripped, text }) {
  /** @type {Token[]} */
  const tokens = [];
  /** @type {('brace' | 'jsx' | 'template')[]} */
  const braces = [];
  /** @type {boolean[]} */
  const parens = [];
  const state = { braces, closedControl: false, jsx, mask, parens, stripped, text, tokens };
  let position = 0;

  if (text.startsWith('#!')) {
    position = push({ end: scanComment({ position: 0, text: `//${text.slice(2)}` }), kind: 'comment', position, state });
  }

  while (position < text.length) {
    position = scanStep({ position, state });
  }

  return tokens;
}

/**
 * @typedef {{ braces: ('brace' | 'jsx' | 'template')[], closedControl: boolean, readonly jsx: boolean, mask: string[] | undefined, parens: boolean[], readonly stripped: string, readonly text: string, readonly tokens: Token[] }} ScanState
 */

/**
 * Scan the token at `position` into the state and return where the next one starts.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanStep({ position, state }) {
  const { text } = state;
  SPACE.lastIndex = position;

  if (SPACE.test(text)) {
    return SPACE.lastIndex;
  }

  const character = text[position];

  if (character === '/' && (text[position + 1] === '/' || text[position + 1] === '*')) {
    return push({ end: scanComment({ position, text }), kind: 'comment', position, state });
  }

  if (character === '"' || character === "'") {
    return push({ end: scanString({ position, text }), kind: 'string', position, state });
  }

  if (character === '`' || (character === '}' && state.braces.at(-1) === 'template')) {
    return pushTemplate({ position, state });
  }

  if (character === '<' && state.jsx && allowsRegex({ state }) && opensElement({ position, text })) {
    return scanJsx({ position, state });
  }

  if (character === '/' && allowsRegex({ state })) {
    return push({ end: scanRegex({ position, text }), kind: 'regex', position, state });
  }

  return scanWord({ position, state });
}

/**
 * Scan a JSX element. When the text there is not an element after all, such as the generic
 * arrow `<T>(value: T) => value`, undo the attempt and scan the `<` as a punctuator.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanJsx({ position, state }) {
  const saved = { braces: [...state.braces], closedControl: state.closedControl, count: state.tokens.length, mask: state.mask?.slice(), parens: [...state.parens] };
  const scanner = {
    fail: ({ message, offset }) => {
      throw new SourceError({ message, offset });
    },
    mask: state.mask,
    push: ({ end, kind, position: start }) => push({ end, kind, position: start, state }),
    scanCode: ({ position: start }) => scanStep({ position: start, state }),
    state,
  };

  try {
    return scanElement({ nested: false, position, scanner });
  } catch (error) {
    if (!(error instanceof SourceError)) {
      throw error;
    }

    state.tokens.length = saved.count;
    Object.assign(state, { braces: saved.braces, closedControl: saved.closedControl, parens: saved.parens });
    for (const [index, character] of (saved.mask ?? []).entries()) {
      state.mask[index] = character;
    }

    return scanWord({ position, state });
  }
}

/**
 * Scan an identifier, number or punctuator.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function scanWord({ position, state }) {
  for (const [pattern, kind] of /** @type {const} */ ([[NUMBER, 'number'], [IDENTIFIER, 'identifier'], [PUNCTUATOR, 'punctuator']])) {
    pattern.lastIndex = position;

    if (pattern.test(state.text)) {
      const end = pattern.lastIndex;

      if (kind === 'punctuator') {
        track({ state, value: state.text.slice(position, end) });
      }

      return push({ end, kind, position, state });
    }
  }

  throw new SourceError({ message: `unexpected character ${JSON.stringify(state.text[position])}`, offset: position });
}

/**
 * Keep the brace and parenthesis stacks that regular expression and template scanning need.
 * @param {{ state: ScanState, value: string }} input
 */
function track({ state, value }) {
  switch (value) {
  case '{': {
    state.braces.push('brace');
  
  break;
  }
  case '}': {
    state.braces.pop();
  
  break;
  }
  case '(': {
    const previous = lastCode({ state });
    state.parens.push(previous?.kind === 'identifier' && CONTROL_HEADS.has(previous.value));
  
  break;
  }
  case ')': {
    state.closedControl = state.parens.pop() ?? false;
  
  break;
  }
  }
}

/**
 * Add one token and return its end.
 * @param {{ end: number, kind: TokenKind, position: number, state: ScanState }} input
 * @returns {number}
 */
function push({ end, kind, position, state }) {
  const blank = !JSX_KINDS.has(kind) && /\s/u.test(state.stripped[position] ?? ' ');

  state.tokens.push({ blank, end, kind, start: position, value: state.text.slice(position, end) });

  return end;
}

/**
 * Scan one template chunk: from a backtick or the brace that closes a substitution, to the
 * closing backtick or the next `${`.
 * @param {{ position: number, state: ScanState }} input
 * @returns {number}
 */
function pushTemplate({ position, state }) {
  const { text } = state;

  if (text[position] === '}') {
    state.braces.pop();
  }

  let index = position + 1;

  while (index < text.length) {
    if (text[index] === '\\') {
      index += 2;
    } else if (text[index] === '`') {
      return push({ end: index + 1, kind: 'template', position, state });
    } else if (text[index] === '$' && text[index + 1] === '{') {
      state.braces.push('template');

      return push({ end: index + 2, kind: 'template', position, state });
    } else {
      index += 1;
    }
  }

  throw new SourceError({ message: 'unterminated template literal', offset: position });
}

/**
 * The last token that is code: neither a comment nor erased by type stripping.
 * @param {{ state: ScanState }} input
 * @returns {Token | undefined}
 */
function lastCode({ state }) {
  return state.tokens.findLast((token) => token.kind !== 'comment' && !token.blank);
}

/**
 * Tell whether a `/` here starts a regular expression rather than a division.
 * @param {{ state: ScanState }} input
 * @returns {boolean}
 */
function allowsRegex({ state }) {
  const previous = lastCode({ state });

  if (previous === undefined) {
    return true;
  }

  if (previous.kind === 'identifier') {
    return REGEX_AFTER_WORDS.has(previous.value);
  }

  if (previous.kind === 'template') {
    return previous.value.endsWith('${');
  }

  if (previous.kind !== 'punctuator') {
    return false;
  }

  if (previous.value === ')') {
    return state.closedControl;
  }

  return !['++', '--', ']'].includes(previous.value);
}
