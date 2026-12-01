/** Find each function whose name does not start with a verb of the declared list or a predicate prefix. */
import { runCheck } from './lib/index.mjs';
import { hasPredicatePrefix } from './predicate-prefixes.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder, splitWords } from './split-words.mjs';
import { VERBS } from './verbs.mjs';

const VALUE_DECORATORS = /(?:^|\.)(?:cached_property|computed_field|deleter|fixture|getter|override|property|setter)$/u;

/**
 * The functions of one source named without a verb. Properties, fixtures and overrides are
 * values or names owned elsewhere, so they are left out, and so is `main`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDeclarations({ source })
    .filter(({ decorators, kind, name }) => {
      const first = splitWords({ name })[0] ?? '';

      return kind === 'function' && name !== 'main' && !isDunder({ name }) && !decorators.some((decorator) => VALUE_DECORATORS.test(decorator)) && !VERBS.has(first) && !hasPredicatePrefix({ name }) && first !== '';
    })
    .map(({ name, offset }) => ({ label: `start the function \`${name}\` with a verb such as \`read_\`, \`build_\` or \`write_\`, or a predicate prefix`, offset }));
}

await runCheck({ inspect });
