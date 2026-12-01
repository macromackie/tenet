/** The first words that make a name read as a question or as an option. */
import { splitWords } from './split-words.mjs';

const PREDICATES = new Set(['are', 'can', 'could', 'did', 'does', 'has', 'have', 'is', 'must', 'needs', 'should', 'supports', 'was', 'were', 'will', 'would']);
const OPTIONS = new Set(['allow', 'disable', 'enable', 'exclude', 'force', 'ignore', 'include', 'keep', 'only', 'require', 'skip', 'use', 'with', 'without']);

/**
 * Tell whether a name starts with a predicate prefix such as `is_`, `has_`, `can_` or `should_`.
 * @param {{ name: string }} input
 * @returns {boolean}
 */
export function hasPredicatePrefix({ name }) {
  const [first = '', ...rest] = splitWords({ name });

  return rest.length > 0 && PREDICATES.has(first);
}

/**
 * Tell whether a name starts with a predicate or an option prefix such as `include_`.
 * @param {{ name: string }} input
 * @returns {boolean}
 */
export function hasBooleanPrefix({ name }) {
  const [first = '', ...rest] = splitWords({ name });

  return rest.length > 0 && (PREDICATES.has(first) || OPTIONS.has(first));
}
