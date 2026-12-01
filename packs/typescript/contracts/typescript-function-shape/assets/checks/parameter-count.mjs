/** Find each function that takes more than three parameters. */
import { findFunctions, runCheck } from './lib/index.mjs';

const MAX_PARAMETERS = 3;

/**
 * The functions with too many parameters in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const found of findFunctions({ source })) {
    if (found.parameters > MAX_PARAMETERS) {
      const offset = source.code[found.name]?.start ?? 0;

      violations.push({ label: `this function takes ${found.parameters} parameters; take at most ${MAX_PARAMETERS}, or one object`, offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
