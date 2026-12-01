/** Find each `throw` of a literal value instead of an `Error` object. */
import { runCheck } from './lib/index.mjs';

const LITERAL_KINDS = new Set(['number', 'regex', 'string', 'template']);
const LITERAL_WORDS = new Set(['false', 'null', 'true', 'undefined']);
const LITERAL_OPENERS = new Set(['[', '{']);

/**
 * Tell whether the code token at `index` starts a literal value.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number }} input
 * @returns {boolean}
 */
function startsLiteral({ code, index }) {
  const token = code[index];

  if (token === undefined) {
    return false;
  }

  const signed = (token.value === '-' || token.value === '+') && code[index + 1]?.kind === 'number';
  const word = token.kind === 'identifier' && LITERAL_WORDS.has(token.value);

  return LITERAL_KINDS.has(token.kind) || LITERAL_OPENERS.has(token.value) || word || signed;
}

/**
 * The throws of literal values in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const statement = token.kind === 'identifier' && token.value === 'throw' && code[index - 1]?.value !== '.';

    if (statement && startsLiteral({ code, index: index + 1 })) {
      violations.push({ label: 'this throws a literal value, which has no stack trace; throw an `Error` object', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
