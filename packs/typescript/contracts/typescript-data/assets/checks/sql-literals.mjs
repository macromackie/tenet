/** Find SQL statement text in the string and template literals of a source. */

const STATEMENT = /^\s*(?:SELECT\b[\s\S]*\bFROM\b|INSERT\s+INTO\b|UPDATE\s+\S+\s+SET\b|DELETE\s+FROM\b)/u;
const OPENING = /^\s*(?:SELECT\b|INSERT\s+INTO\b|UPDATE\b|DELETE\s+FROM\b)/u;
const NOT_TAGS = new Set(['await', 'case', 'delete', 'else', 'extends', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);

/**
 * One literal that begins SQL text. `open` tells that the statement continues past the literal,
 * by a `${` substitution or by a `+`.
 * @typedef {{ readonly open: boolean, readonly tagged: boolean, readonly token: import('./lib/tokenize-source.mjs').Token }} SqlLiteral
 */

/**
 * The literals of a source whose text starts a SQL statement: `SELECT ... FROM`, `INSERT INTO`,
 * `UPDATE ... SET` or `DELETE FROM`, or, when the literal goes on in a `${` or a `+`, the opening
 * of one. A template that continues a statement after a substitution is not listed again.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly SqlLiteral[]}
 */
export function listSqlLiterals({ source }) {
  const { code } = source;
  const found = [];

  for (const [index, token] of code.entries()) {
    const isString = token.kind === 'string';
    const isTemplate = token.kind === 'template' && token.value.startsWith('`');

    if (!isString && !isTemplate) {
      continue;
    }

    const open = (isTemplate && token.value.endsWith('${')) || code[index + 1]?.value === '+';
    const text = token.value.slice(1, token.value.endsWith('${') ? -2 : -1);
    const previous = code[index - 1];
    const tagged = isTemplate && previous?.kind === 'identifier' && !NOT_TAGS.has(previous.value);

    if (STATEMENT.test(text) || (open && OPENING.test(text))) {
      found.push({ open, tagged, token });
    }
  }

  return found;
}
