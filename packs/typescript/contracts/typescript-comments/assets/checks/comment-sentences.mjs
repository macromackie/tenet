/** Find each comment that does not start with a capital letter. */
import { DIRECTIVE, readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';


/**
 * The comments whose first letter is lower case, leaving out tool directives.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source }).flatMap((comment) => {
    const line = comment.lines.find((entry) => entry.text !== '');
    const first = line?.text[0] ?? '';
    const lower = first !== first.toUpperCase() && first === first.toLowerCase();

    if (line === undefined || !comment.leading || !lower || DIRECTIVE.test(line.text) || line.text.startsWith('/')) {
      return [];
    }

    return [{ label: 'a comment starts with a lower-case letter; write sentences that start with a capital', offset: line.offset }];
  });
}

await runCheck({ inspect });
