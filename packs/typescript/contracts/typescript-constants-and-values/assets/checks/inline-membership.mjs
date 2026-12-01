/** Find each membership test against a collection written at the test. */
import { runCheck } from './lib/index.mjs';
import { isTestFile, opensArray } from './value-tokens.mjs';

const SEARCHES = new Set(['includes', 'indexOf']);

/**
 * Whether the array literal from `open` to `close` lists at least one element and no spread.
 * @param {{ close: number, code: readonly import('./lib/tokenize-source.mjs').Token[], open: number }} input
 * @returns {boolean}
 */
function listsElements({ close, code, open }) {
  return close > open + 1 && !code.slice(open + 1, close).some((token) => token.value === '...');
}

/**
 * The tests in one source of the form `[a, b].includes(x)`, `[a, b].indexOf(x)` and `new Set([a, b]).has(x)`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.value === '[' && opensArray({ code, index })) {
      const close = partners.get(index) ?? index;
      const isSearch = code[close + 1]?.value === '.' && SEARCHES.has(code[close + 2]?.value ?? '') && code[close + 3]?.value === '(';

      if (isSearch && listsElements({ close, code, open: index })) {
        violations.push({ label: `this list is a closed set with no name; declare it once and call \`${code[close + 2].value}\` on the constant`, offset: token.start });
      }
    }

    const isNewSet = token.value === 'new' && code[index + 1]?.value === 'Set' && code[index + 2]?.value === '(' && code[index + 3]?.value === '[';

    if (isNewSet) {
      const close = partners.get(index + 3) ?? index + 3;
      const call = partners.get(index + 2) ?? index + 2;
      const isHas = call === close + 1 && code[call + 1]?.value === '.' && code[call + 2]?.value === 'has' && code[call + 3]?.value === '(';

      if (isHas && listsElements({ close, code, open: index + 3 })) {
        violations.push({ label: 'this set is built at the test; declare it once as a named constant and call `has` on it', offset: token.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: isTestFile });
