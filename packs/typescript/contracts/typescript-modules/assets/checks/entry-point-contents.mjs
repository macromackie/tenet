/** Find each statement of an `index.ts` entry point that is not a named re-export. */
import { isEntryPoint, readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether a statement is `export { ... } from`, `export type { ... } from` or `export * as Name from`.
 * @param {{ statement: import('./module-statements.mjs').ModuleStatement }} input
 * @returns {boolean}
 */
function isNamedReexport({ statement }) {
  const values = statement.tokens.map((token) => token.value);
  const list = values[1] === 'type' ? 2 : 1;
  const named = values[list] === '{';
  const namespace = values[list] === '*' && values[list + 1] === 'as';

  return statement.kind === 'export-from' && (named || namespace);
}

/**
 * The statements of one entry point that are not named re-exports.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  if (!isEntryPoint({ file: source.path })) {
    return [];
  }

  return readStatements({ source })
    .filter((statement) => !isNamedReexport({ statement }))
    .map((statement) => ({ label: 'an entry point holds only named re-exports; move this statement into a module and re-export it', offset: statement.tokens[0]?.start ?? 0 }));
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
