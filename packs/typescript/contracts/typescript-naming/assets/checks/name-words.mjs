/** Word lists that the naming checks share. */

/** Prefixes that make a boolean or a boolean function read as a question. */
export const PREDICATE_PREFIXES = new Set(['are', 'can', 'did', 'does', 'had', 'has', 'have', 'is', 'must', 'needs', 'should', 'was', 'were', 'will']);

/** Prefixes that make a boolean read as an option that a caller sets. */
export const OPTION_PREFIXES = new Set(['allow', 'disable', 'enable', 'force', 'hide', 'include', 'keep', 'show', 'skip', 'use']);

/** Words that a plural noun can be although they do not end in `s`. */
const IRREGULAR_PLURALS = new Set(['children', 'criteria', 'feet', 'geese', 'media', 'men', 'mice', 'people', 'teeth', 'women']);

/**
 * Tell whether a lower-case word reads as a plural noun.
 * @param {{ word: string }} input
 * @returns {boolean}
 */
export function isPlural({ word }) {
  return IRREGULAR_PLURALS.has(word) || (word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('us'));
}
