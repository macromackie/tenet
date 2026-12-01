/** Find each function named `get_`, `fetch_` or `load_` that should start with `read_`. */
import { runCheck } from './lib/index.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder, splitWords } from './split-words.mjs';

const READS = new Set(['fetch', 'get', 'load']);

/**
 * The functions of one source named with another verb for reading.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDeclarations({ source })
    .filter(({ decorators, kind, name }) => kind === 'function' && !isDunder({ name }) && !decorators.includes('override') && READS.has(splitWords({ name })[0] ?? ''))
    .map(({ name, offset }) => ({ label: `start \`${name}\` with \`read_\`, the one verb for reading a value`, offset }));
}

await runCheck({ inspect });
