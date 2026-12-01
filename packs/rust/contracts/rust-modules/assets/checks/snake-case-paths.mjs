/** Find each Rust file or folder inside a package whose name is not lower_snake_case. */
import { findPackage, readCargo, runCheck } from './lib/index.mjs';

const SNAKE_CASE = /^[a-z][a-z0-9]*(?:_[a-z0-9]+)*$/u;

/**
 * The badly named parts of one source's path, below its package folder.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const found = findPackage({ file: source.path, packages: (await readCargo({ scope })).packages });

  if (found === undefined) {
    return [];
  }

  const inside = found.folder === '' ? source.path : source.path.slice(found.folder.length + 1);
  const parts = inside.replace(/\.rs$/u, '').split('/');

  return parts
    .filter((part) => !SNAKE_CASE.test(part))
    .map((part) => ({ label: `\`${part}\` in \`${inside}\` is not lower_snake_case`, offset: 0 }));
}

await runCheck({ inspect });
