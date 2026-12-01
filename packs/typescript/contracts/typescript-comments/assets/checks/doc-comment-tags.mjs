/** Find each doc comment that has an `@param`, `@returns` or `@throws` tag, or an empty body. */
import { readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';

const TAG = /^@(?:param|returns?|throws)\b/u;

/**
 * The tagged or empty doc comments of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readComments({ source }).flatMap((comment) => {
    if (comment.kind !== 'doc') {
      return [];
    }

    const tag = comment.lines.find((line) => TAG.test(line.text));

    if (tag !== undefined) {
      return [{ label: `a doc comment has a \`${tag.text.split(/\s/u)[0]}\` tag; the signature declares it, so write prose`, offset: tag.offset }];
    }

    return comment.lines.every((line) => line.text === '') ? [{ label: 'a doc comment has no body; write what the code does and why', offset: comment.start }] : [];
  });
}

await runCheck({ inspect });
