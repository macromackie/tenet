/** Find each comment that opens with a step number or letter, such as `1.`, `(2)`, `b)` or `Step 3`. */
import { readComments, runCheck } from './lib/index.mjs';

const STEP = /^(?:\d+[.):]|\(\d+\)|[a-z][.)]|\([a-z]\)|step\s+\d+\b[.:]?)(?:\s|$)/iu;

/**
 * The comments of one source whose first line is a step label.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source })
    .map((comment) => comment.lines.find(({ text }) => text !== ''))
    .filter((line) => line !== undefined && STEP.test(line.text))
    .map((line) => ({ label: `the comment numbers a step (\`${line?.text.split(/\s/u)[0] ?? ''}\`); name the step or give it a function`, offset: line?.offset ?? 0 }));
}

await runCheck({ inspect });
