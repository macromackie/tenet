/** Find each source file that holds more than 300 lines. */
import { runCheck } from './lib/index.mjs';

const MAX_LINES = 300;

/**
 * The file-length violation of one source, if any.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const lines = source.text.split('\n');
  const count = lines.at(-1) === '' ? lines.length - 1 : lines.length;

  if (count <= MAX_LINES) {
    return [];
  }

  const offset = lines.slice(0, MAX_LINES).reduce((total, line) => total + line.length + 1, 0);

  return [{ label: `this file holds ${count} lines, more than ${MAX_LINES}; split it along its roles`, offset }];
}

await runCheck({ inspect });
