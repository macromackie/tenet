/** What the naming checks share: the words of a name and the word lists the clauses name. */

/** The first words of a boolean name that read as a question. */
export const PREDICATES = new Set(['are', 'can', 'contains', 'did', 'does', 'ends', 'has', 'is', 'matches', 'must', 'needs', 'should', 'starts', 'supports', 'was', 'will']);

/** The first words of a boolean field, binding or parameter: predicates and options. */
export const BOOLEAN_FIRST_WORDS = new Set([...PREDICATES, 'allow', 'allows', 'disable', 'enable', 'exclude', 'force', 'include', 'keep', 'only', 'skip', 'use', 'with', 'without']);

/** The words that end a measured number: units, and measures of a count. */
export const UNITS = new Set([
  'b', 'bits', 'bps', 'byte', 'bytes', 'cents', 'count', 'day', 'days', 'depth', 'gb', 'gib', 'h', 'hour', 'hours', 'hz', 'kb', 'khz', 'kib', 'len', 'length', 'mb', 'mhz', 'mib', 'micros', 'millis', 'min', 'mins', 'minute', 'minutes', 'ms',
  'msec', 'nanos', 'ns', 'pct', 'percent', 'px', 'ratio', 's', 'sec', 'second', 'seconds', 'secs', 'tb', 'ticks', 'us', 'usec', 'week', 'weeks',
]);

const IRREGULAR_PLURALS = new Set(['children', 'indices', 'men', 'people', 'vertices', 'women']);

/**
 * The lower-case words of a snake_case, SCREAMING_CASE or CamelCase name.
 * @param {{ name: string }} input
 * @returns {readonly string[]}
 */
export function splitWords({ name }) {
  return name.split('_').flatMap((part) => part.match(/[A-Z]+(?![a-z])|[A-Z]?[a-z]+|\d+/gu) ?? []).map((word) => word.toLowerCase());
}

/**
 * Tell whether a word is a plural noun: it ends in `s` but not in `ss`, `us` or `is`, or is irregular.
 * @param {{ word: string }} input
 * @returns {boolean}
 */
export function isPlural({ word }) {
  return IRREGULAR_PLURALS.has(word) || (word.length > 2 && word.endsWith('s') && !['ss', 'us', 'is'].some((ending) => word.endsWith(ending)));
}
