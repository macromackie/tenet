/** Find each comment that carries a copyright or license notice. */
import { readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';

const NOTICE = /^(?:copyright\s*(?::|\(c\)|©|\d{4}|by\b)|\(c\)\s*\d{4}|©|licensed under\b)|\bSPDX-License-Identifier\b/iu;

/**
 * The notice lines of the comments in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source }).flatMap((comment) =>
    comment.lines.flatMap((line) => (NOTICE.test(line.text) ? [{ label: 'a source file carries a license notice; the LICENSE file holds it', offset: line.offset }] : [])),
  );
}

await runCheck({ inspect });
