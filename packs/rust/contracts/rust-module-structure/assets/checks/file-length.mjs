/** Find each source file that holds more than 300 lines. */
import { runCheck } from './lib/index.mjs';

const MAX_LINES = 300;

/**
 * The first line past the limit of one source, when it has one.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const lines = source.text.split('\n');

  if (lines.at(-1) === '') {
    lines.pop();
  }

  if (lines.length <= MAX_LINES) {
    return [];
  }

  const offset = lines.slice(0, MAX_LINES).reduce((sum, line) => sum + line.length + 1, 0);

  return [{ label: `the file holds ${lines.length} lines, more than ${MAX_LINES}; split it along its jobs`, offset }];
}

await runCheck({ inspect });
