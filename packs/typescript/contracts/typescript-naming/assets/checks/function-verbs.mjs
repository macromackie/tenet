/** Find each lower-case function name that does not start with a listed verb, a predicate prefix, `on` or `use`. */
import { findFunctions, readFunctionName, runCheck, splitWords } from './lib/index.mjs';
import { PREDICATE_PREFIXES } from './name-words.mjs';
import { VERBS } from './verbs.mjs';

const PREFIXES = new Set(['on', 'use']);

/** Names the language defines or calls. */
const LANGUAGE_NAMES = new Set(['constructor', 'toJSON', 'toLocaleString', 'toString', 'valueOf']);

/**
 * Tell whether a function's body only returns a field of `this`, such as `total() { return this.#total; }`. Such a
 * method is named for its field.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], found: import('./lib/find-functions.mjs').FoundFunction }} input
 * @returns {boolean}
 */
function returnsField({ code, found }) {
  const body = code.slice(found.body, found.end).map((token) => token.value);
  const [open, keyword, self, dot, , ...rest] = body;
  const isShape = open === '{' && keyword === 'return' && self === 'this' && dot === '.';

  return isShape && ['}', ';}'].includes(rest.join(''));
}

/**
 * The function names in one source that start with no listed verb.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const found of findFunctions({ source })) {
    const name = readFunctionName({ code: source.code, found });
    const value = name?.token.value ?? '';
    const [first = ''] = splitWords({ name: value });
    const known = VERBS.has(first) || PREDICATE_PREFIXES.has(first) || PREFIXES.has(first);

    if (name !== undefined && !name.accessor && /^[a-z]/u.test(value) && !LANGUAGE_NAMES.has(value) && !known && !returnsField({ code: source.code, found })) {
      violations.push({ label: `the function name \`${value}\` does not start with a verb, such as \`readInvoice\``, offset: name.token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
