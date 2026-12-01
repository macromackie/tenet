/** Find each comment or docstring that holds a task marker such as `TODO` or `FIXME`. */
import { runCheck } from './lib/index.mjs';
import { readDocstrings } from './read-docstrings.mjs';

const MARKER = /\b(?:FIXME|HACK|TODO|XXX)\b/u;

/**
 * The task markers of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const comments = source.tokens.filter((token) => token.kind === 'comment').map((token) => ({ offset: token.start, text: token.value }));
  const docstrings = readDocstrings({ source });

  return [...comments, ...docstrings].flatMap(({ offset, text }) => {
    const marker = MARKER.exec(text)?.[0];

    return marker === undefined ? [] : [{ label: `track this work in the issue tracker and remove the \`${marker}\` marker`, offset }];
  });
}

await runCheck({ inspect });
