/** Find each numeric timeout or limit whose name does not end with a unit. */
import { runCheck, splitWords } from './lib/index.mjs';
import { isPlural } from './name-words.mjs';

const TIME_UNITS = new Set(['days', 'hours', 'microseconds', 'milliseconds', 'minutes', 'ms', 'nanoseconds', 'ns', 'seconds', 'weeks']);
const SIZE_UNITS = new Set(['bytes', 'cents', 'chars', 'characters', 'dollars', 'gb', 'kb', 'mb', 'percent', 'pixels', 'px', 'usd']);
const LIMIT_WORDS = new Set(['limit', 'max']);

/**
 * Why a numeric name lacks a unit, or an empty string when it has one or is not a measure.
 * @param {{ name: string }} input
 * @returns {string}
 */
function readProblem({ name }) {
  const words = splitWords({ name });
  const last = words.at(-1) ?? '';

  if (words.includes('timeout') && !TIME_UNITS.has(last)) {
    return `the timeout \`${name}\` does not end with a time unit such as \`Ms\` or \`Seconds\``;
  }

  const limited = words.some((word) => LIMIT_WORDS.has(word)) && !LIMIT_WORDS.has(last);
  const measured = TIME_UNITS.has(last) || SIZE_UNITS.has(last) || isPlural({ word: last });

  if (words.some((word) => LIMIT_WORDS.has(word)) && !(limited && measured)) {
    return `the limit \`${name}\` does not end with a unit or the plural noun it counts, such as \`maxBytes\` or \`maxRetries\``;
  }

  return '';
}

/**
 * Tell whether the name at `index` is annotated `number` or initialized to a number literal.
 * @param {{ index: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isNumeric({ index, tokens }) {
  const colon = tokens[index + 1]?.value === '?' ? index + 2 : index + 1;
  const annotated = tokens[colon]?.value === ':' && tokens[colon + 1]?.value === 'number';
  const literal = tokens[index + 1]?.value === '=' && tokens[index + 2]?.kind === 'number';

  return annotated || literal;
}

/**
 * The numeric names in one source that lack a unit.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const [index, token] of tokens.entries()) {
    const problem = token.kind === 'identifier' && tokens[index - 1]?.value !== '.' && isNumeric({ index, tokens }) ? readProblem({ name: token.value }) : '';

    if (problem !== '') {
      violations.push({ label: problem, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
