/** Find each `Schema.NullOr`, `Schema.UndefinedOr` and `Schema.optional` in a file that imports `effect`. */
import { findMembers, readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The schema constructors of one source that carry `null` or `undefined` inward.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code } = source;

  return findMembers({ code, members: ['NullOr', 'UndefinedOr', 'optional'], module: 'Schema', names }).map((index) => ({
    label: `\`Schema.${code[index]?.value}\` carries \`null\` or \`undefined\` into owned types; use \`Schema.OptionFromNullOr\` or a sibling`,
    offset: code[index - 2]?.start ?? 0,
  }));
}

await runCheck({ inspect });
