/** Find each `condition && value || fallback` that stands in for a conditional operator. */
import { runCheck } from './lib/index.mjs';

const COMPARISONS = new Set(['<', '<=', '==', '===', '>', '>=', '!=', '!==', 'in', 'instanceof']);
const STARTS = new Set(['(', ',', ';', '=', '=>', '[', '{', '?', ':', '||', '??', 'return', '+=', '||=', '&&=', '??=', '...']);
const ENDS = new Set([')', ']', '}', ',', ';', ':']);
const LITERAL_KINDS = new Set(['number', 'string']);
const LITERAL_WORDS = new Set(['null', 'undefined']);

/**
 * The index after the fallback that starts at `index` when it is one literal, or -1.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function readLiteralEnd({ code, index, partners }) {
  const token = code[index];

  if (token === undefined) {
    return -1;
  }

  if (LITERAL_KINDS.has(token.kind) || LITERAL_WORDS.has(token.value) || (token.kind === 'template' && token.value.endsWith('`'))) {
    return index + 1;
  }

  const empty = (token.value === '[' || token.value === '{') && partners.get(index) === index + 1;

  return empty ? index + 2 : -1;
}

/**
 * The `&&` that opens the same operand group as the `||` at `index`, walking back over brackets. It is
 * -1 when a boundary comes first, and -2 when a comparison sits between them.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findAndBefore({ code, index, partners }) {
  let at = index - 1;
  let compared = false;

  while (at >= 0) {
    const value = code[at]?.value ?? '';
    const mate = partners.get(at);
    const closes = mate !== undefined && mate < at;

    if (value === '&&') {
      return compared ? -2 : at;
    }

    if (STARTS.has(value) && !closes) {
      return -1;
    }

    compared = compared || COMPARISONS.has(value) || value === '!';
    at = closes ? mate - 1 : at - 1;
  }

  return -1;
}

/**
 * The `||` tokens of one source that supply a literal fallback to an `&&`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const end = token.value === '||' ? readLiteralEnd({ code, index: index + 1, partners }) : -1;
    const next = code[end];
    const finished = end !== -1 && (next === undefined || ENDS.has(next.value) || text.slice(code[end - 1].end, next.start).includes('\n'));

    if (finished && findAndBefore({ code, index, partners }) >= 0) {
      violations.push({ label: '`condition && value || fallback` imitates a conditional operator and returns the fallback when the value is falsy; write an `if`', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
