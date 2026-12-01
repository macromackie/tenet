/** Find each call of `downcast_ref`, `downcast_mut`, `downcast` or `is::<T>` as a method or a path. */
import { runCheck } from './lib/index.mjs';

const DOWNCASTS = new Set(['downcast', 'downcast_mut', 'downcast_ref']);

/**
 * The downcasts of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const reached = ['.', '::'].includes(code[index - 1]?.value ?? '');
    const next = code[index + 1]?.value ?? '';
    const downcast = DOWNCASTS.has(token.value) && (next === '(' || next === '::');
    const typeTest = token.value === 'is' && next === '::';

    if (reached && (downcast || typeTest)) {
      violations.push({ label: `\`${token.value}\` recovers a type at run time; match on a typed error instead`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
