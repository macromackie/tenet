/** Find each inner `#![allow(…)]` or `#![expect(…)]` attribute, alone or inside `cfg_attr`. */
import { listLintAttributes } from './lint-attributes.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The module-wide lint suppressions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return listLintAttributes({ source })
    .filter(({ attribute }) => attribute.inner)
    .map(({ attribute, level }) => ({ label: `\`#![${level}(…)]\` silences a lint for the whole module; put it on the item that needs it`, offset: attribute.start }));
}

await runCheck({ inspect });
