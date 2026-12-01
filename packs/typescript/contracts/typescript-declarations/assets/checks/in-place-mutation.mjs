/** Find each call of `.sort(` and `.reverse(` on an array, and each use of the `delete` operator. */
import { runCheck } from './lib/index.mjs';

const LITERAL_KINDS = new Set(['number', 'string', 'template']);

/**
 * Tell whether a `.sort(` or `.reverse(` call is made on an array. `reverse()` takes nothing, and
 * `sort` takes nothing or a comparator, so a call that passes a string, a number, an object
 * literal or two arguments belongs to some other API.
 * @param {{ at: number, source: import('./lib/read-source.mjs').Source }} input The index of the method name.
 * @returns {boolean}
 */
function isArrayCall({ at, source }) {
  const { code } = source;
  const first = code[at + 2];

  if (code[at + 1]?.value !== '(') {
    return false;
  }

  if (code[at]?.value === 'reverse') {
    return first?.value === ')';
  }

  return first?.value === ')' || !(LITERAL_KINDS.has(first?.kind ?? '') || first?.value === '{' || first?.value === '[' || hasTwoArguments({ at, source }));
}

/**
 * Tell whether the call whose name is at `at` passes two or more arguments, as Effect's
 * `Array.sort(items, order)` does. That call returns a new array.
 * @param {{ at: number, source: import('./lib/read-source.mjs').Source }} input The index of the method name.
 * @returns {boolean}
 */
function hasTwoArguments({ at, source }) {
  const { code, partners } = source;
  const close = partners.get(at + 1) ?? at + 1;

  for (let index = at + 2; index < close; index += 1) {
    if (code[index]?.value === ',' && index + 1 < close) {
      return true;
    }

    index = ['(', '[', '{'].includes(code[index]?.value ?? '') ? (partners.get(index) ?? index) : index;
  }

  return false;
}

/**
 * The in-place mutations in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const previous = code[index - 1]?.value;
    const isMember = token.kind === 'identifier' && (previous === '.' || previous === '?.');

    if (isMember && (token.value === 'sort' || token.value === 'reverse') && isArrayCall({ at: index, source })) {
      violations.push({ label: `\`${token.value}\` changes the array in place; use \`${token.value === 'sort' ? 'toSorted' : 'toReversed'}\``, offset: token.start });
    }

    const next = code[index + 1];

    if (token.value === 'delete' && token.kind === 'identifier' && !isMember && next?.kind === 'identifier') {
      violations.push({ label: '`delete` changes the object in place; build a new object with rest destructuring', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
