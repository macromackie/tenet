/** Find each inherent `impl` block after the first one for the same self type in a file. */
import { findItems, runCheck } from './lib/index.mjs';

/**
 * The repeated inherent `impl` blocks of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const seen = new Set();
  const violations = [];

  for (const item of findItems({ source }).filter((found) => found.kind === 'impl' && found.trait === '')) {
    if (seen.has(item.name)) {
      violations.push({ label: `a second inherent \`impl ${item.name}\` block; move its items into the first one`, offset: source.code[item.first]?.start ?? 0 });
    }

    seen.add(item.name);
  }

  return violations;
}

await runCheck({ inspect });
