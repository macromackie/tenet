/** Find each `new Promise` whose executor is an `async` function. */
import { runCheck } from './lib/index.mjs';

/**
 * The async promise executors in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const words = code.slice(index, index + 4).map((entry) => entry.value).join(' ');

    if (token.value === 'new' && words === 'new Promise ( async') {
      violations.push({ label: 'an `async` executor loses what it throws after its first `await`; await the work outside `new Promise`', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
