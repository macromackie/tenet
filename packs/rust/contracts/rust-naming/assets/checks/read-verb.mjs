/** Find each function named `get_`, `fetch_` or `load_` that should start with `read_`. */
import { listDeclarations } from './declarations.mjs';
import { runCheck } from './lib/index.mjs';

const WRONG = ['fetch_', 'get_', 'load_'];

/**
 * The functions of one source named with a reading verb other than `read`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return listDeclarations({ source })
    .filter((found) => found.kind === 'item' && found.itemKind === 'fn' && !found.fixed && WRONG.some((prefix) => found.name.startsWith(prefix)))
    .map((found) => ({ label: `\`${found.name}\` reads a value; start its name with \`read_\``, offset: source.code[found.index]?.start ?? 0 }));
}

await runCheck({ inspect });
