/** Find each hand-written `impl Error for …` of the standard `Error` trait. */
import { findItems, runCheck } from './lib/index.mjs';

const ERROR_TRAITS = new Set(['Error', 'core::error::Error', 'error::Error', 'std::error::Error']);

/**
 * The hand-written `Error` implementations of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return findItems({ source })
    .filter((item) => item.kind === 'impl' && ERROR_TRAITS.has(item.trait.replace(/^::/u, '')))
    .map((item) => ({ label: `\`impl ${item.trait} for ${item.name}\` is written by hand; derive it`, offset: source.code[item.first]?.start ?? 0 }));
}

await runCheck({ inspect });
