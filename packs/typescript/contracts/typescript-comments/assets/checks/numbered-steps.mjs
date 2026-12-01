/** Find each comment that opens with a step number or letter, such as `// 4.` or `// (g)`. */
import { readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';

const STEP = /^(?:\(\d{1,2}\)|\([A-Za-z]\)|\d{1,2}[.)]|[A-Za-z][.)])(?:\s|$)/u;

/**
 * The comments whose first line opens with a step mark.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source }).flatMap((comment) => {
    const line = comment.lines.find((entry) => entry.text !== '');

    return line !== undefined && STEP.test(line.text) ? [{ label: 'a comment numbers a step; name the step in words', offset: line.offset }] : [];
  });
}

await runCheck({ inspect });
