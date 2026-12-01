/** Find each item that a library crate root defines, other than modules, re-exports and `extern crate`. */
import { findItems, isLibraryRoot, readCargo, runCheck } from './lib/index.mjs';

const DECLARATIONS = new Set(['extern crate', 'mod']);

/**
 * The items a library root defines itself.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if (!isLibraryRoot({ cargo: await readCargo({ scope }), file: source.path })) {
    return [];
  }

  return findItems({ source })
    .filter((item) => item.parent === -1 && !DECLARATIONS.has(item.kind) && !(item.kind === 'use' && item.visibility !== ''))
    .map((item) => ({ label: `\`${item.kind} ${item.name}\` is defined in the crate root; move it into a module and re-export it`, offset: source.code[item.first]?.start ?? 0 }));
}

await runCheck({ inspect });
