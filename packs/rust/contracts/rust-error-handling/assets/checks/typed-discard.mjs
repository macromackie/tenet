/** Find each `let _ =` that discards a value without naming its type. */
import { runCheck } from './lib/index.mjs';

/**
 * The untyped discards of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code
    .filter((token, index) => token.value === 'let' && code[index + 1]?.value === '_' && code[index + 2]?.value === '=')
    .map((token) => ({ label: '`let _ =` hides what it discards; write `let _: T =` or handle the value', offset: token.start }));
}

await runCheck({ inspect });
