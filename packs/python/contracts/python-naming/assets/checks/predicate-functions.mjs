/** Find each function that returns `bool` and is not named with a predicate prefix. */
import { runCheck } from './lib/index.mjs';
import { hasPredicatePrefix } from './predicate-prefixes.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder } from './split-words.mjs';

/**
 * The `-> bool` functions of one source whose name does not read as a question.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDeclarations({ source })
    .filter(({ decorators, kind, name, returns }) => kind === 'function' && returns.length === 1 && returns[0]?.value === 'bool' && !isDunder({ name }) && !decorators.includes('override') && !hasPredicatePrefix({ name }))
    .map(({ name, offset }) => ({ label: `name the predicate \`${name}\` with a prefix such as \`is_\`, \`has_\`, \`can_\` or \`should_\``, offset }));
}

await runCheck({ inspect });
