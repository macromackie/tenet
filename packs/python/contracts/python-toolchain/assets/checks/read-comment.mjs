/** Read the parts of a comment that can hold a suppression directive. */

/**
 * The `#`-separated parts of a comment token, trimmed, so that `# keep  # noqa: S603` gives two.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {readonly string[]}
 */
export function readSegments({ token }) {
  return token.value.split('#').slice(1).map((segment) => segment.trim());
}

/**
 * Tell whether a part holds a word at its start, followed by the end or a character that is not
 * a letter, digit or underscore.
 * @param {{ segment: string, word: string }} input
 * @returns {boolean}
 */
export function startsWithWord({ segment, word }) {
  return segment.toLowerCase().startsWith(word) && !/[\p{L}\p{N}_]/u.test(segment[word.length] ?? '');
}
