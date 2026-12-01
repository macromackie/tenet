/** What the expression checks share: operand ends, comma-separated elements and object literals. */
import { findFunctions } from './lib/index.mjs';

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

const WORDS_BEFORE_OPERAND = new Set([
  'await', 'case', 'delete', 'do', 'else', 'extends', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield',
]);
const OBJECT_AFTER = new Set(['(', ',', ':', '=', '?', '??', '||', '&&', '||=', '&&=', '??=', '...', '[', 'return', 'yield', 'await', 'throw', 'default']);

/**
 * Tell whether a token can end an operand, so that a `+` or `-` after it is binary.
 * @param {{ token: Token | undefined }} input
 * @returns {boolean}
 */
export function endsOperand({ token }) {
  if (token === undefined) {
    return false;
  }

  if (token.kind === 'identifier') {
    return !WORDS_BEFORE_OPERAND.has(token.value);
  }

  if (token.kind === 'template') {
    return token.value.endsWith('`');
  }

  return ['number', 'regex', 'string'].includes(token.kind) || [')', ']', '}', '++', '--'].includes(token.value);
}

/**
 * The elements between `start` and `end` of the code, split at the commas that are not inside
 * brackets. Each element is a token range with `end` exclusive, and an empty one is left out.
 * @param {{ code: readonly Token[], end: number, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {readonly { end: number, start: number }[]}
 */
export function splitElements({ code, end, partners, start }) {
  const elements = [];
  let from = start;

  for (let index = start; index < end; index += 1) {
    const mate = partners.get(index);

    if (mate !== undefined && mate > index) {
      index = mate;
    } else if (code[index]?.value === ',' && code[index]?.kind === 'punctuator') {
      elements.push({ end: index, start: from });
      from = index + 1;
    }
  }

  elements.push({ end, start: from });

  return elements.filter((element) => element.end > element.start);
}

/**
 * Mark every token index from `open` to its mate in `set`.
 * @param {{ mate: number | undefined, open: number, set: Set<number> }} input
 */
function markRange({ mate, open, set }) {
  for (let index = open; index <= (mate ?? open); index += 1) {
    set.add(index);
  }
}

/**
 * The token indexes inside destructuring patterns and parameter lists, where `{` is not an object literal.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {Set<number>}
 */
function listPatternTokens({ source }) {
  const { code, partners } = source;
  const inside = new Set();

  for (const found of findFunctions({ source })) {
    markRange({ mate: found.close, open: found.open, set: inside });
  }

  for (const [index, token] of code.entries()) {
    const previous = code[index - 1]?.value ?? '';
    const mate = partners.get(index);
    const declares = ['const', 'let', 'var'].includes(previous) || (previous === '(' && code[index - 2]?.value === 'catch');
    const assigns = (token.value === '{' || token.value === '[') && mate !== undefined && code[mate + 1]?.value === '=';

    if ((token.value === '{' || token.value === '[') && (declares || assigns)) {
      markRange({ mate, open: index, set: inside });
    }
  }

  return inside;
}

/**
 * Tell whether the braces at `open` hold the start of an object literal's elements: nothing, a
 * spread, a computed key, a key followed by `:`, `,` or `}`, or a method.
 * @param {{ code: readonly Token[], mate: number, open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function startsLikeObject({ code, mate, open, partners }) {
  const first = code[open + 1];
  const second = code[open + 2]?.value ?? '';

  if (open + 1 === mate || first?.value === '...' || first?.value === '[') {
    return true;
  }

  const isKey = ['identifier', 'number', 'string'].includes(first?.kind ?? '');
  const method = second === '(' && code[(partners.get(open + 2) ?? 0) + 1]?.value === '{';

  return isKey && ([':', ',', '}'].includes(second) || method || ['async', 'get', 'set'].includes(first?.value ?? ''));
}

/**
 * The object literals of a source, as the indexes of their braces. A brace is a literal when it
 * follows a token that starts an expression, is not part of a pattern or parameter list, and
 * holds keys, spreads or methods.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { close: number, open: number }[]}
 */
export function listObjectLiterals({ source }) {
  const { code, partners } = source;
  const patterns = listPatternTokens({ source });
  const literals = [];

  for (const [open, token] of code.entries()) {
    const close = partners.get(open);
    const previous = code[open - 1];
    const container = previous?.value === '{' && code[open - 2]?.kind === 'jsx';

    if (token.value !== '{' || token.kind !== 'punctuator' || close === undefined || close < open || patterns.has(open)) {
      continue;
    }

    if ((OBJECT_AFTER.has(previous?.value ?? '') || container) && startsLikeObject({ code, mate: close, open, partners })) {
      literals.push({ close, open });
    }
  }

  return literals;
}
