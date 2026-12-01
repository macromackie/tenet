/** Find each `++` and `--` operator. */
import { runCheck } from './lib/index.mjs';

/**
 * The increment and decrement operators in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return source.code
    .filter((token) => token.kind === 'punctuator' && (token.value === '++' || token.value === '--'))
    .map((token) => ({ label: `write \`${token.value === '++' ? '+= 1' : '-= 1'}\` instead of \`${token.value}\``, offset: token.start }));
}

await runCheck({ inspect });
