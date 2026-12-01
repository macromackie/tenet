/** Find each SQL statement text outside a store module, a file or folder named `store`. */
import { isTestPath, runCheck } from './lib/index.mjs';
import { readSqlStrings } from './read-sql.mjs';

const SCHEMA_OWNERS = new Set(['alembic', 'migrations', 'versions']);

/**
 * Tell whether a file may hold SQL: a store module, a migration or a test.
 * @param {{ file: string }} input The path relative to the scope.
 * @returns {boolean}
 */
function isExempt({ file }) {
  const parts = file.split('/');
  const stem = (parts.at(-1) ?? '').replace(/\.py$/u, '');

  return isTestPath({ file }) || stem === 'store' || parts.some((part) => part === 'store' || SCHEMA_OWNERS.has(part));
}

/**
 * The SQL statements of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readSqlStrings({ source }).map(({ offset }) => ({ label: 'SQL text belongs in a store module; move this statement into a `store` file or folder', offset }));
}

await runCheck({ inspect, skip: (file) => isExempt({ file }) });
