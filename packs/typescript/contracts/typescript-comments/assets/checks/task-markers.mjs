/** Find each comment that holds a task marker such as `TODO`, `FIXME`, `XXX` or `HACK`. */
import { readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';

const UPPER_MARKER = /\b(?:TODO|FIXME|XXX|HACK)\b/u;
const TAG_MARKER = /@(?:todo|fixme)\b/iu;
const LEADING_MARKER = /^(?:todo|fixme|xxx|hack)\s*(?:\(|:|$)/iu;

/**
 * The marker words of the comments in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source }).flatMap((comment) =>
    comment.lines.flatMap((line, index) => {
      const marked = UPPER_MARKER.test(line.text) || TAG_MARKER.test(line.text) || (index === 0 && LEADING_MARKER.test(line.text));

      return marked ? [{ label: 'a comment holds a task marker; file the work in the tracker and remove the comment', offset: line.offset }] : [];
    }),
  );
}

await runCheck({ inspect });
