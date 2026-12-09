/** Find each `return undefined` in a file that imports `effect`. */
import { readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The uses of `return undefined` in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code } = source;

  return code.flatMap((token, index) =>
    token.value === 'return' && code[index + 1]?.value === 'undefined' && code[index + 2]?.kind !== 'identifier' && code[index + 2]?.value !== '.'
      ? [{ label: '`return undefined` says absent without a type; return `Option.none()`', offset: token.start }]
      : [],
  );
}

await runCheck({ inspect });
