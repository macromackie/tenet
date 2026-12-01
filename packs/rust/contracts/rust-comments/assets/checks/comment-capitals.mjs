/** Find each comment whose first word does not start with a capital letter or inline code. */
import { readComments, runCheck } from './lib/index.mjs';

const OPENING = /^["[]?(?:\p{Lu}|`)/u;

/**
 * The comments of one source that open in lower case or with a sign.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source })
    .map((comment) => comment.lines.find(({ text }) => text !== ''))
    .filter((line) => line !== undefined && !OPENING.test(line.text))
    .map((line) => ({ label: `the comment opens with \`${line?.text.split(/\s/u)[0] ?? ''}\`; start a sentence with a capital letter`, offset: line?.offset ?? 0 }));
}

await runCheck({ inspect });
