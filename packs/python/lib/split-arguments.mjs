/**
 * @typedef {{ readonly code: readonly import('./tokenize-source.mjs').Token[], readonly open: number, readonly partners: ReadonlyMap<number, number> }} SplitArgumentsInput
 */

/**
 * Split the inside of the bracket that opens at `open` into its comma-separated parts. Each part
 * is a range of indexes into `code`, `from` inclusive and `to` exclusive; a trailing comma adds
 * no part.
 * @param {SplitArgumentsInput} input The code tokens, their bracket pairs and the opening bracket.
 * @returns {readonly { from: number, to: number }[]} The parts in order.
 */
export function splitArguments({ code, open, partners }) {
  const close = partners.get(open) ?? open;
  const parts = [];
  let start = open + 1;

  for (let index = open + 1; index <= close; index += 1) {
    const token = code[index];

    if (index < close && token?.kind === 'operator' && ['(', '[', '{'].includes(token.value)) {
      index = partners.get(index) ?? close;
    } else if (index === close || token?.value === ',') {
      if (index > start) {
        parts.push({ from: start, to: index });
      }

      start = index + 1;
    }
  }

  return parts;
}
