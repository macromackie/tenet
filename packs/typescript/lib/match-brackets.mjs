/** @typedef {{ readonly tokens: readonly import('./tokenize-source.mjs').Token[] }} MatchBracketsInput */

const OPENERS = new Map([['(', ')'], ['[', ']'], ['{', '}']]);

/**
 * Pair each opening bracket in a code token list with its closing bracket, by index, both ways.
 * A template chunk that ends in `${` opens like `{`, and the chunk after it closes it.
 * @param {MatchBracketsInput} input The code tokens.
 * @returns {ReadonlyMap<number, number>} Each bracket's index mapped to its mate's.
 */
export function matchBrackets({ tokens }) {
  const partners = new Map();
  const open = [];

  for (const [index, token] of tokens.entries()) {
    const opens = OPENERS.has(token.value) || (token.kind === 'template' && token.value.endsWith('${'));
    const closes = [')', ']', '}'].includes(token.value) || (token.kind === 'template' && token.value.startsWith('}'));

    if (closes && open.length > 0) {
      const mate = open.pop();

      partners.set(index, mate);
      partners.set(mate, index);
    }

    if (opens) {
      open.push(index);
    }
  }

  return partners;
}
