/** Find each numeric limit or duration named with `timeout`, `limit` or `max` that ends without a unit. */
import { runCheck } from './lib/index.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder, splitWords } from './split-words.mjs';
import { UNITS } from './unit-names.mjs';

const KINDS = new Set(['field', 'parameter', 'variable']);
const LIMIT_WORDS = new Set(['limit', 'max', 'timeout']);
/** Last words that name a value with no unit: a status, a code or a factor that scales a limit. */
const UNITLESS = new Set(['code', 'factor', 'multiplier', 'ratio', 'scale', 'status']);
const ARITHMETIC = new Set(['(', ')', '*', '**', '+', '-', '/', '//', '%']);

/**
 * Tell whether a declaration is numeric: annotated `int` or `float`, or set to a number or an
 * arithmetic expression of numbers.
 * @param {Pick<import('./read-declarations.mjs').Declaration, 'annotation' | 'value'>} input
 * @returns {boolean}
 */
function isNumeric({ annotation, value }) {
  const isAnnotated = annotation.some((token) => token.kind === 'name' && ['float', 'int'].includes(token.value));
  const isNumber = value.some((token) => token.kind === 'number') && value.every((token) => token.kind === 'number' || ARITHMETIC.has(token.value));

  return isAnnotated || isNumber;
}

/**
 * The numeric limits of one source whose name ends without a unit. A name whose last word is a status, a code or a
 * factor, such as `TIMEOUT_EXIT_STATUS` or `timeout_multiplier`, names no limit or duration.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDeclarations({ source })
    .filter((declaration) => {
      const words = splitWords({ name: declaration.name });

      return KINDS.has(declaration.kind) && !isDunder({ name: declaration.name }) && isNumeric(declaration) && words.some((word) => LIMIT_WORDS.has(word)) && !UNITS.has(words.at(-1) ?? '') && !UNITLESS.has(words.at(-1) ?? '');
    })
    .map(({ name, offset }) => ({ label: `end \`${name}\` with a unit such as \`_ms\`, \`_seconds\` or \`_bytes\``, offset }));
}

await runCheck({ inspect });
