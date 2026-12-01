/** Find SQL statement text built by `${}` interpolation or by `+` concatenation. */
import { runCheck } from './lib/index.mjs';
import { listSqlLiterals } from './sql-literals.mjs';

const LEFT_OUT = /(?:^|\/)(?:__tests__|tests?)\/|\.(?:spec|test)\.[cm]?tsx?$/u;

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return listSqlLiterals({ source })
    .filter(({ open, tagged }) => open && !tagged)
    .map(({ token }) => ({ label: 'SQL statement text is built by interpolation or concatenation; write one literal and bind each value as a parameter', offset: token.start }));
}

await runCheck({ inspect, skip: (file) => LEFT_OUT.test(file) });
