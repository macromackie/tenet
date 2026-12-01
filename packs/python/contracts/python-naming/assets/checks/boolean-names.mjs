/** Find each boolean variable, parameter or field whose name has no predicate or option prefix. */
import { runCheck } from './lib/index.mjs';
import { hasBooleanPrefix } from './predicate-prefixes.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder } from './split-words.mjs';

const KINDS = new Set(['field', 'parameter', 'variable']);

/**
 * The boolean declarations of one source that are named without a prefix. A name is boolean
 * when it is annotated `bool` or assigned `True` or `False`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDeclarations({ source })
    .filter(({ annotation, kind, name, value }) => {
      const isBoolean = (annotation.length === 1 && annotation[0]?.value === 'bool') || (value.length === 1 && ['False', 'True'].includes(value[0]?.value ?? ''));

      return KINDS.has(kind) && isBoolean && name !== '_' && !isDunder({ name }) && !hasBooleanPrefix({ name });
    })
    .map(({ name, offset }) => ({ label: `start the boolean \`${name}\` with a prefix such as \`is_\`, \`has_\`, \`can_\` or \`include_\``, offset }));
}

await runCheck({ inspect });
