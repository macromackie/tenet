/** Read a statement `NAME = value` or `NAME: annotation = value` whose value is one literal. */

/**
 * The simple assignment a statement is, if it is one. `literal` is `number` for a number with an
 * optional sign, `string` for strings joined by implicit concatenation, and `other` for any other
 * value. `numbers` lists the indexes in `source.code` of the number token of a number literal.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: import('./lib/read-statements.mjs').Statement }} input
 * @returns {{ literal: 'number' | 'other' | 'string', name: import('./lib/tokenize-source.mjs').Token, numbers: readonly number[] } | undefined}
 */
export function readAssignment({ source, statement }) {
  const { code, partners } = source;
  const name = code[statement.from];

  if (statement.keyword !== '' || name?.kind !== 'name') {
    return undefined;
  }

  let equals = statement.from + 1;

  if (code[equals]?.value === ':') {
    for (equals += 1; equals < statement.to && code[equals]?.value !== '='; equals += 1) {
      equals = ['(', '[', '{'].includes(code[equals]?.value ?? '') ? (partners.get(equals) ?? equals) : equals;
    }
  }

  if (code[equals]?.value !== '=' || code[equals]?.kind !== 'operator') {
    return undefined;
  }

  const value = code.slice(equals + 1, statement.to);
  const signed = ['-', '+'].includes(value[0]?.value ?? '') && value[0]?.kind === 'operator' ? value.slice(1) : value;
  const isNumber = signed.length === 1 && signed[0]?.kind === 'number';
  const isString = value.length > 0 && value.every((token) => token.kind === 'string' && !(token.prefix ?? '').includes('f') && !(token.prefix ?? '').includes('b'));
  const literal = isNumber ? 'number' : isString ? 'string' : 'other';

  return { literal, name, numbers: isNumber ? [equals + 1 + value.length - 1] : [] };
}
