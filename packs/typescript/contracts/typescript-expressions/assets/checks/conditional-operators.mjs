/** Find each conditional operator `condition ? yes : no`. */
import { runCheck } from './lib/index.mjs';

/**
 * The `?` tokens of one source that are neither optional chaining nor nullish operators.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return source.code
    .filter((token) => token.kind === 'punctuator' && token.value === '?')
    .map((token) => ({ label: 'a conditional operator packs a branch into an expression; use an `if` or a lookup', offset: token.start }));
}

await runCheck({ inspect });
