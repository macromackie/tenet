/** Find each `if` with an `else` block whose whole condition is negated. */
import { listIfs } from './if-statements.mjs';
import { runCheck } from './lib/index.mjs';

const LOOSE = new Set(['&&', '||', '??', '?', ':', ',', '=', '=>', '==', '===', '+=', '-=', '...']);
const TIGHT = new Set(['!', '<', '>', '<=', '>=', '&', '|', '^', '<<', '>>', '>>>', 'in', 'instanceof']);
const WORDS = new Set(['in', 'instanceof']);

/**
 * The depth-zero operators of a condition, in order.
 * @param {{ condition: { end: number, start: number }, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly string[]}
 */
function listOperators({ condition, source }) {
  const { code, partners } = source;
  const operators = [];
  let at = condition.start;

  while (at < condition.end) {
    const mate = partners.get(at);
    const token = code[at];

    if (mate !== undefined && mate > at) {
      at = mate + 1;
      continue;
    }

    if (token !== undefined && (token.kind === 'punctuator' || WORDS.has(token.value))) {
      operators.push(token.value);
    }

    at += 1;
  }

  return operators;
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const statement of listIfs({ source })) {
    const operators = listOperators({ condition: statement.condition, source });
    const first = code[statement.condition.start];
    const otherwise = statement.otherwise;
    const loose = operators.some((operator) => LOOSE.has(operator));
    const negation =
      first?.value === '!' && code[statement.condition.start + 1]?.value !== '!' && operators.every((operator, at) => (at === 0 ? operator === '!' : operator === '.' || operator === '?.'));
    const inequality =
      operators.filter((operator) => operator === '!==' || operator === '!=').length === 1 && !operators.some((operator) => TIGHT.has(operator));

    if (otherwise?.block === true && !loose && (negation || inequality)) {
      violations.push({ label: 'the condition of an `if` with an `else` block is negated; swap the blocks and test the positive form', offset: code[statement.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
