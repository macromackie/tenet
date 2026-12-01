/** Read dotted names such as `pytest.mark.skip` from a token list. */

/**
 * Every dotted name of a source that does not follow a `.`, with the index of its first token
 * and of the `(` that calls it, or -1 when it is not called.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { chain: string, first: number, open: number }[]}
 */
export function readChains({ source }) {
  const { code } = source;
  const chains = [];

  for (let index = 0; index < code.length; index += 1) {
    if (code[index]?.kind !== 'name' || code[index - 1]?.value === '.') {
      continue;
    }

    let end = index;

    while (code[end + 1]?.value === '.' && code[end + 2]?.kind === 'name') {
      end += 2;
    }

    const chain = code.slice(index, end + 1).map((token) => token.value).join('');

    chains.push({ chain, first: index, open: code[end + 1]?.value === '(' ? end + 1 : -1 });
  }

  return chains;
}
