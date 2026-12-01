/** Find each `while (true)`, `while (1)` and `do ... while (true)` loop. */
import { runCheck } from './lib/index.mjs';

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) => {
    const [open, literal, close] = code.slice(index + 1, index + 4);
    const constant = literal?.value === 'true' || literal?.value === '1';

    return token.value === 'while' && token.kind === 'identifier' && code[index - 1]?.value !== '.' && open?.value === '(' && constant && close?.value === ')'
      ? [{ label: 'a loop with no condition is written `for (;;)`', offset: token.start }]
      : [];
  });
}

await runCheck({ inspect });
