/** Find each non-null assertion: a postfix `!` that type stripping erased. */
import { runCheck } from './lib/index.mjs';

const DECLARATION_STARTS = new Set([
  ',', ';', '{', '}', 'accessor', 'const', 'declare', 'let', 'override', 'private', 'protected',
  'public', 'readonly', 'static', 'var',
]);

/**
 * Tell whether the `!` at `index` is a definite assignment, such as `let total!: number`,
 * rather than an assertion on a value.
 * @param {{ index: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function assignsDefinitely({ index, tokens }) {
  const name = tokens[index - 1];

  if (tokens[index + 1]?.value !== ':' || name?.kind !== 'identifier') {
    return false;
  }

  const before = tokens[index - 2];

  return before === undefined || DECLARATION_STARTS.has(before.value);
}

/**
 * The non-null assertions in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const [index, token] of tokens.entries()) {
    const erased = token.kind === 'punctuator' && token.value === '!' && token.blank;

    if (erased && !assignsDefinitely({ index, tokens })) {
      violations.push({ label: 'the postfix `!` claims this value is never null or undefined without checking it', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
