/** Find SQL statement text in a file that is not a store module. */
import { runCheck } from './lib/index.mjs';
import { listSqlLiterals } from './sql-literals.mjs';

const LEFT_OUT = /(?:^|\/)(?:__tests__|migrations?|tests?)\/|\.(?:spec|test)\.[cm]?tsx?$/u;
const STORE = /(?:^|\/)store(?:\.[cm]?tsx?)?(?:\/|$)/u;

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return listSqlLiterals({ source }).map(({ token }) => ({ label: 'SQL statement text outside a store module; move it into a `store` file or folder and call its function', offset: token.start }));
}

await runCheck({ inspect, skip: (file) => LEFT_OUT.test(file) || STORE.test(file) });
