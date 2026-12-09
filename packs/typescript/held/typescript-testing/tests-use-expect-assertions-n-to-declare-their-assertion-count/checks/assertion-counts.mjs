/** Find each call of `expect.hasAssertions()`. */
import { runCheck } from './lib/index.mjs';

/**
 * The `expect.hasAssertions` references of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) =>
    token.value === 'expect' && token.kind === 'identifier' && code[index - 1]?.value !== '.' && code[index + 1]?.value === '.' && code[index + 2]?.value === 'hasAssertions'
      ? [{ label: '`expect.hasAssertions()` passes with one assertion of many; declare the count with `expect.assertions(n)`', offset: token.start }]
      : [],
  );
}

await runCheck({ inspect });
