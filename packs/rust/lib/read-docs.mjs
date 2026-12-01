/** The outer doc comments of an item, found in the full token list. */

/**
 * The outer doc comments of an item: those right above its first token, and those between its
 * attributes.
 * @param {{ first: number, keyword: number, source: import('./read-source.mjs').Source }} input
 * @returns {readonly import('./tokenize-source.mjs').Token[]}
 */
export function readDocs({ first, keyword, source }) {
  const { code, tokens } = source;
  const start = code[first]?.start ?? 0;
  const stop = code[keyword]?.start ?? 0;
  let index = findTokenAt({ start, tokens });
  const docs = [];

  while (index > 0 && tokens[index - 1]?.kind === 'comment') {
    index -= 1;
  }

  for (; index < tokens.length && (tokens[index]?.start ?? stop) < stop; index += 1) {
    if (tokens[index]?.doc === 'outer') {
      docs.push(tokens[index]);
    }
  }

  return docs;
}

/**
 * The index of the token that starts at `start`, by binary search over tokens in source order,
 * or -1 when none does.
 * @param {{ start: number, tokens: readonly import('./tokenize-source.mjs').Token[] }} input
 * @returns {number}
 */
function findTokenAt({ start, tokens }) {
  let low = 0;
  let high = tokens.length - 1;

  while (low <= high) {
    const middle = (low + high) >> 1;
    const found = tokens[middle]?.start ?? 0;

    if (found === start) {
      return middle;
    }

    if (found < start) {
      low = middle + 1;
    } else {
      high = middle - 1;
    }
  }

  return -1;
}
