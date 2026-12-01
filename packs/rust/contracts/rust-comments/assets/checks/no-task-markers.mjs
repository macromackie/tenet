/** Find each task marker in a comment: `TODO`, `FIXME`, `XXX` or `HACK`, or one of them in lower case before `:` or `(`. */
import { readComments, runCheck } from './lib/index.mjs';

const UPPER = /\b(?:TODO|FIXME|XXX|HACK)\b/u;
const MARKED = /\b(?:todo|fixme|xxx|hack)\s*[:(]/iu;

/**
 * The comment lines of one source that hold a task marker.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source })
    .flatMap((comment) => comment.lines)
    .filter(({ text }) => UPPER.test(text) || MARKED.test(text))
    .map(({ offset }) => ({ label: 'a task marker in a comment; do the work or track it where work is tracked', offset }));
}

await runCheck({ inspect });
