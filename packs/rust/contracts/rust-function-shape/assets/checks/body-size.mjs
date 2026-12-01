/** Find each function whose body holds more than 50 lines of code. */
import { findItems, runCheck } from './lib/index.mjs';

const MAX_LINES = 50;
/** An `expect` or `allow` of Clippy's `too_many_lines`, with which the house lets a function run long for a reason. */
const SUPPRESSION = /^(?:allow|expect)\s*\([^)]*\bclippy::too_many_lines\b/u;

/**
 * The functions of one source that are too long.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, text } = source;
  const starts = [0];

  for (let at = text.indexOf('\n'); at !== -1; at = text.indexOf('\n', at + 1)) {
    starts.push(at + 1);
  }

  /**
   * The 0-based line that holds the string offset.
   * @param {{ offset: number }} input
   * @returns {number}
   */
  const lineOf = ({ offset }) => {
    let [low, high] = [0, starts.length - 1];

    while (low < high) {
      const middle = Math.ceil((low + high) / 2);

      if ((starts[middle] ?? 0) <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    return low;
  };
  const violations = [];

  const items = findItems({ source }).filter((found) => found.kind === 'fn' && found.body !== -1 && !found.attributes.some((attribute) => SUPPRESSION.test(attribute.text)));

  for (const item of items) {
    const lines = new Set();

    for (const token of code.slice(item.body + 1, item.end)) {
      for (let line = lineOf({ offset: token.start }); line <= lineOf({ offset: token.end - 1 }); line += 1) {
        lines.add(line);
      }
    }

    if (lines.size > MAX_LINES) {
      violations.push({ label: `\`${item.name}\` has ${lines.size} lines of code; at most ${MAX_LINES}`, offset: code[item.keyword + 1]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
