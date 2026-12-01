/** Find each variable, parameter or type parameter whose name is a single character other than `_`. */
import { listDeclarations } from './declarations.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The one-character names of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return listDeclarations({ source })
    .filter((found) => ['binding', 'generic', 'param'].includes(found.kind) && [...found.name].length === 1 && found.name !== '_')
    .map((found) => ({ label: `\`${found.name}\` is a single character; write a name that says what the ${found.kind === 'generic' ? 'type parameter' : 'value'} is`, offset: source.code[found.index]?.start ?? 0 }));
}

await runCheck({ inspect });
