/** Find the test functions of a source. */
import { findDefinitions } from './lib/index.mjs';

/**
 * Every `def` whose name starts with `test`, which is how pytest and unittest find tests.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/find-definitions.mjs').Definition[]}
 */
export function findTests({ source }) {
  return findDefinitions({ source }).filter((definition) => definition.kind === 'def' && /^test/u.test(source.code[definition.name]?.value ?? ''));
}
