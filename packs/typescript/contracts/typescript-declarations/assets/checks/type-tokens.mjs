/** The tokens of a source with its types in place, and where the brackets of those tokens pair. */
import { matchBrackets } from './lib/index.mjs';

/**
 * Every token of a source except comments, types included, and the pairing of its brackets.
 * `blank` is true on the tokens that belong to a type.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {{ all: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }}
 */
export function readAllTokens({ source }) {
  const all = source.tokens.filter((token) => token.kind !== 'comment');

  return { all, partners: matchBrackets({ tokens: all }) };
}

/**
 * The index after the angle brackets that open at `open`, or `open` when they are not closed.
 * @param {{ all: readonly import('./lib/tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
export function skipAngles({ all, open, partners }) {
  let depth = 0;
  let at = open;

  while (at < all.length) {
    const value = all[at]?.value ?? '';
    const mate = partners.get(at);

    if (value === '<') {
      depth += 1;
    } else if (/^>+$/u.test(value)) {
      depth -= value.length;
    } else if (mate !== undefined && mate > at) {
      at = mate;
    } else if (['{', '}', ';', ')'].includes(value)) {
      return open;
    }

    at += 1;

    if (depth <= 0) {
      return at;
    }
  }

  return open;
}
