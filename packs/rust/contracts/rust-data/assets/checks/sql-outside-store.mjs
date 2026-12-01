/** Find each SQL statement literal in a file whose path has no `store` file or folder. */
import { findItems, findTestSpans, isInSpans, readTestFiles, runCheck } from './lib/index.mjs';
import { isStatement, readLiteral } from './sql-text.mjs';

const EXEMPT_FOLDERS = new Set(['migrations']);

/**
 * Tell whether a path is a store module: a file `store.rs` or a folder `store`.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
function isStorePath({ file }) {
  return file.split('/').some((part) => part === 'store' || part === 'store.rs');
}

/**
 * The SQL statement literals of one source outside a store module.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const isTestFile = await readTestFiles({ scope });
  const { path } = source;

  if (isStorePath({ file: path }) || isTestFile(path) || path.split('/').some((part) => EXEMPT_FOLDERS.has(part))) {
    return [];
  }

  const spans = findTestSpans({ items: findItems({ source }) });

  return source.code
    .filter((token, index) => token.kind === 'string' && isStatement({ text: readLiteral({ token }) }) && !isInSpans({ index, spans }))
    .map((token) => ({ label: 'SQL statement text outside a store module; move the query into the `store` module that owns the table', offset: token.start }));
}

await runCheck({ inspect });
