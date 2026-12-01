/** Read the condition of an `if` or `elif` header as the tokens outside brackets. */

/**
 * The indexes of the condition's tokens that sit outside brackets, in order. Bracketed parts
 * are skipped but their opening bracket is kept, so `f(x)` gives `f` and `(`.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: import('./lib/read-statements.mjs').Statement }} input
 * @returns {readonly number[]}
 */
export function readTopLevel({ source, statement }) {
  const { code, partners } = source;
  const indexes = [];

  for (let index = statement.from + 1; index < statement.to; index += 1) {
    indexes.push(index);

    if (['(', '[', '{'].includes(code[index]?.value ?? '') && code[index]?.kind === 'operator') {
      index = partners.get(index) ?? index;
    }
  }

  return indexes;
}
