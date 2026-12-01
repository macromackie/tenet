/** Find each call of `forEach`, `reduce` or `reduceRight`, and each `for...in` loop. */
import { runCheck } from './lib/index.mjs';

const CALLBACK_LOOPS = new Set(['forEach', 'reduce', 'reduceRight']);

/**
 * Whether the `for (` at `index` is a `for...in` header: an `in` at depth zero before any `;`.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function isForIn({ index, source }) {
  const { code, partners } = source;
  const open = index + 1;
  const close = partners.get(open) ?? open;
  let at = open + 1;

  while (at < close) {
    const mate = partners.get(at);

    if (mate !== undefined && mate > at) {
      at = mate + 1;
      continue;
    }

    if (code[at]?.value === ';') {
      return false;
    }

    if (code[at]?.value === 'in') {
      return true;
    }

    at += 1;
  }

  return false;
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const previous = code[index - 1]?.value;
    const member = previous === '.' || previous === '?.';

    const library = /^[A-Z]/u.test(code[index - 2]?.value ?? '');

    if (member && !library && CALLBACK_LOOPS.has(token.value) && code[index + 1]?.value === '(') {
      violations.push({ label: `\`${token.value}\` hides a loop in a callback; use \`for...of\` or a named transform`, offset: token.start });
    }

    if (!member && token.value === 'for' && code[index + 1]?.value === '(' && isForIn({ index, source })) {
      violations.push({ label: '`for...in` walks inherited keys; use `for...of` over `Object.keys` or `Object.entries`', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
