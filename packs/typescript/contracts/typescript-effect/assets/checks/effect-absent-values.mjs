/** Find each `Option.match` and `return undefined` in a file that imports `effect`. */
import { findMembers, readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The uses of `Option.match` and `return undefined` in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code } = source;
  const matches = findMembers({ code, members: ['match'], module: 'Option', names }).map((index) => ({ label: '`Option.match` brings the old branch on absence back; use `Option.map`, `Option.flatMap` or `Option.getOrElse`', offset: code[index - 2]?.start ?? 0 }));
  const returns = code.flatMap((token, index) =>
    token.value === 'return' && code[index + 1]?.value === 'undefined' && code[index + 2]?.kind !== 'identifier' && code[index + 2]?.value !== '.'
      ? [{ label: '`return undefined` says absent without a type; return `Option.none()`', offset: token.start }]
      : [],
  );

  return [...matches, ...returns];
}

await runCheck({ inspect });
