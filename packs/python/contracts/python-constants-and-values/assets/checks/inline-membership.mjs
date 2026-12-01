/** Find each membership test against a collection written at the test. */
import { runCheck } from './lib/index.mjs';

const CLOSERS = new Set([')', ']', '}']);
const OPENERS = new Set(['(', '[', '{']);
const BOUNDARIES = new Set(['and', 'assert', 'await', 'elif', 'else', 'if', 'in', 'is', 'lambda', 'not', 'or', 'return', 'while', 'yield']);
const COLLECTIONS = new Set(['frozenset', 'list', 'set', 'tuple']);

/**
 * Tell whether an `in` is a membership test and not the `in` of a `for` target list.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function isMembership({ code, index, partners }) {
  let position = index - 1;

  if (code[position]?.value === 'not') {
    return true;
  }

  while (position >= 0) {
    const token = code[position];

    if (token?.kind === 'name' && token.value === 'for') {
      return false;
    }

    if (token?.kind === 'operator' && CLOSERS.has(token.value)) {
      position = (partners.get(position) ?? position) - 1;
    } else if ((token?.kind === 'name' && !BOUNDARIES.has(token.value)) || (token?.kind === 'operator' && [',', '.', '*'].includes(token.value))) {
      position -= 1;
    } else {
      return true;
    }
  }

  return true;
}

/**
 * Tell whether the bracket at `open` holds a comprehension or generator: a `for` at its own depth.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function holdsFor({ code, open, partners }) {
  const close = partners.get(open) ?? open;

  for (let index = open + 1; index < close; index += 1) {
    if (code[index]?.kind === 'name' && code[index]?.value === 'for') {
      return true;
    }

    index = OPENERS.has(code[index]?.value ?? '') && code[index]?.kind === 'operator' ? (partners.get(index) ?? index) : index;
  }

  return false;
}

/**
 * Tell whether the bracket at `open` holds a comma at its own depth, or nothing.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function holdsComma({ code, open, partners }) {
  const close = partners.get(open) ?? open;

  for (let index = open + 1; index < close; index += 1) {
    if (code[index]?.value === ',' && code[index]?.kind === 'operator') {
      return true;
    }

    index = OPENERS.has(code[index]?.value ?? '') && code[index]?.kind === 'operator' ? (partners.get(index) ?? index) : index;
  }

  return close === open + 1;
}

/**
 * Tell whether the operand that starts at `index` is a collection written out in place.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function isLiteralCollection({ code, index, partners }) {
  const token = code[index];
  const input = { code, open: index, partners };
  const after = code[(partners.get(index) ?? index) + 1]?.value ?? '';
  const chained = ['.', '(', '['].includes(after);

  if (token?.kind === 'operator' && !chained) {
    return (token.value === '(' && holdsComma(input) && !holdsFor(input)) || (['[', '{'].includes(token.value) && !holdsFor(input));
  }

  const next = code[index + 1];

  return token?.kind === 'name' && COLLECTIONS.has(token.value) && next?.value === '(' && ['(', '[', '{'].includes(code[index + 2]?.value ?? '');
}

/**
 * The membership tests of one source that use a collection written at the test.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.kind === 'name' && token.value === 'in' && isMembership({ code, index, partners }) && isLiteralCollection({ code, index: index + 1, partners })) {
      violations.push({ label: 'this membership test rebuilds a collection on every call; name it as a module-level `frozenset`', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
