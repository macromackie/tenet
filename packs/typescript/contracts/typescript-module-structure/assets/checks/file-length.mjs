/** Find each source file that holds more than 300 lines. */
import { runCheck } from './lib/index.mjs';

const MAX_LINES = 300;

/**
 * The finding for one source past the limit, at its first line over it.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const lines = source.text.split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;

  if (count <= MAX_LINES) {
    return [];
  }

  const offset = lines.slice(0, MAX_LINES).reduce((sum, line) => sum + line.length + 1, 0);

  return [{ label: `this file holds ${count} lines; keep it to ${MAX_LINES} by splitting it along its ideas`, offset }];
}

await runCheck({ inspect });
