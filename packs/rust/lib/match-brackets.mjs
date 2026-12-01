/** @typedef {{ readonly tokens: readonly import('./tokenize-source.mjs').Token[] }} MatchBracketsInput */

const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);

/**
 * Pair each opening bracket in a code token list with its closing bracket, by index, both ways.
 * Angle brackets are not paired, because `<` and `>` are also operators.
 * @param {MatchBracketsInput} input The code tokens.
 * @returns {ReadonlyMap<number, number>} Each bracket's index mapped to its mate's.
 */
export function matchBrackets({ tokens }) {
  const partners = new Map();
  const open = [];

  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'punctuator') {
      continue;
    }

    if (CLOSERS.has(token.value) && open.length > 0) {
      const mate = open.pop();

      partners.set(index, mate);
      partners.set(mate, index);
    }

    if (OPENERS.has(token.value)) {
      open.push(index);
    }
  }

  return partners;
}
