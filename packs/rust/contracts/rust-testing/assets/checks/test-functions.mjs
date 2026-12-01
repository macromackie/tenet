/** The shared reader of this contract's checks: the functions that the test harness runs. */
import { findItems } from './lib/index.mjs';

/**
 * The `fn` items that carry `#[test]` or a path ending in `::test`, such as `#[tokio::test]`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/find-items.mjs').Item[]}
 */
export function findTestFunctions({ source }) {
  return findItems({ source }).filter((item) => item.kind === 'fn' && item.body !== -1 && item.attributes.some(({ name }) => name === 'test' || name.endsWith('::test')));
}
