/** Find each `mod` declaration with a visibility, except a crate root's own children. */
import { findItems, isCrateRoot, readCargo, runCheck } from './lib/index.mjs';

/**
 * The visible module declarations in one source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const root = isCrateRoot({ cargo: await readCargo({ scope }), file: source.path });

  return findItems({ source })
    .filter((item) => item.kind === 'mod' && item.visibility !== '' && !(root && item.parent === -1))
    .map((item) => ({ label: `\`${item.visibility} mod ${item.name}\` is a child below the crate root; declare it \`mod ${item.name};\` and re-export its items`, offset: source.code[item.first]?.start ?? 0 }));
}

await runCheck({ inspect });
