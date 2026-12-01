/** Find each use of `Effect.ignore`, `Effect.ignoreCause`, `Effect.option` and `Effect.orElseSucceed` in a file that imports `effect`. */
import { findMembers, readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The combinators of one source that turn a failure into success.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code } = source;

  return findMembers({ code, members: ['ignore', 'ignoreCause', 'option', 'orElseSucceed'], module: 'Effect', names }).map((index) => ({
    label: `\`Effect.${code[index]?.value}\` discards a failure; handle the specific error or let it fail`,
    offset: code[index - 2]?.start ?? 0,
  }));
}

await runCheck({ inspect });
