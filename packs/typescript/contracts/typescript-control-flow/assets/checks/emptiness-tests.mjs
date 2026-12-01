/** Find each emptiness test of a collection that is not `length === 0`, `length > 0`, `size === 0` or `size > 0`. */
import { runCheck } from './lib/index.mjs';

const COUNTS = new Set(['length', 'size']);
const BOUNDARIES = new Set(['(', '{', '[', ',', '=', '=>', 'return', '&&', '||', '?', ':', ';', '}']);
const NOT_READS = new Set(['(', '=', '+=', '-=', '++', '--']);
const ZERO_TESTS = new Map([['!==', '0'], ['!=', '0'], ['==', '0'], ['<=', '0'], ['>=', '1'], ['<', '1']]);

/**
 * The index where the member chain that ends at `end` starts, such as `a.b[0].items`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findChainStart({ code, end, partners }) {
  let at = end;

  for (;;) {
    const token = code[at - 1];
    const mate = partners.get(at - 1);

    if (token?.value === '.' || token?.value === '?.') {
      at -= 1;
    } else if (token !== undefined && (token.value === ')' || token.value === ']') && mate !== undefined) {
      at = mate;
    } else if (token?.kind === 'identifier' && !BOUNDARIES.has(token.value) && token.value !== 'typeof' && token.value !== 'await') {
      at -= 1;
    } else {
      return at;
    }
  }
}

/**
 * Whether the token at `index` is a boundary that makes the chain after it an operand of a test.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number }} input
 * @returns {boolean}
 */
function isBoundary({ code, index }) {
  const value = code[index]?.value;

  return index < 0 || (value !== undefined && BOUNDARIES.has(value));
}

/**
 * Whether the chain from `start` to `end` is tested for truth: negated, the left side of a logical
 * operator or a ternary, or an operand of an `if` or `while` condition.
 * @param {{ end: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {boolean}
 */
function isTruthTest({ end, source, start }) {
  const { code, partners } = source;
  const before = code[start - 1]?.value;
  const after = code[end]?.value;

  if (before === '!') {
    return true;
  }

  const operand = isBoundary({ code, index: start - 1 }) || before === '!';

  if (operand && (after === '&&' || after === '||' || after === '?')) {
    return true;
  }

  const open = findOpen({ code, partners, start });
  const head = open === undefined ? undefined : code[open - 1]?.value;

  return (head === 'if' || head === 'while') && operand && (after === ')' || after === '&&' || after === '||');
}

/**
 * The index of the nearest unclosed `(` before `start`, or -1.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {number}
 */
function findOpen({ code, partners, start }) {
  let at = start - 1;

  while (at >= 0) {
    const mate = partners.get(at);

    if (code[at]?.value === '(' && mate !== undefined && mate > start) {
      return at;
    }

    at -= 1;
  }

  return -1;
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const member = code[index - 1]?.value === '.' || code[index - 1]?.value === '?.';
    const after = code[index + 1]?.value ?? '';

    if (!member || !COUNTS.has(token.value) || NOT_READS.has(after)) {
      continue;
    }

    const start = findChainStart({ code, end: index - 1, partners });
    const wrong = ZERO_TESTS.get(after) === code[index + 2]?.value && code[index + 2]?.kind === 'number';
    const truth = !wrong && isTruthTest({ end: index + 1, source, start });

    if (wrong || truth) {
      violations.push({ label: `\`${token.value}\` is tested ${wrong ? `with \`${after}\`` : 'as a truth value'}; write \`${token.value} === 0\` or \`${token.value} > 0\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
