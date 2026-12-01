/** What the SQL checks share: the text of a string literal and the test for SQL in it. */

const FRAGMENT_STARTS = new Set(['AND', 'FROM', 'GROUP', 'HAVING', 'INNER', 'JOIN', 'LEFT', 'LIMIT', 'OFFSET', 'ON', 'OR', 'ORDER', 'RETURNING', 'SET', 'VALUES', 'WHERE']);
const LOWER_PAIRS = new Set(['group by', 'inner join', 'left join', 'order by']);
const OPERATOR = /[=<>$?]/u;

/**
 * The text a string token holds, without its prefix, quotes or line continuations. Escapes stay as written.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {string}
 */
export function readLiteral({ token }) {
  const { value } = token;
  const open = value.indexOf('"');
  const prefix = value.slice(0, open);

  if (prefix.includes('r')) {
    const hashes = prefix.length - prefix.indexOf('r') - 1;

    return value.slice(open + 1, value.length - 1 - hashes);
  }

  return value.slice(open + 1, -1).split('\\\n').map((line, index) => (index === 0 ? line : line.trimStart())).join('');
}

/**
 * Tell whether a literal is a whole SQL statement: `SELECT ... FROM`, `INSERT INTO`, `UPDATE ... SET` or `DELETE FROM`,
 * written in one case so that a capitalized sentence is not taken for SQL.
 * @param {{ text: string }} input
 * @returns {boolean}
 */
export function isStatement({ text }) {
  const words = text.trim().split(/\s+/u);
  const [first = ''] = words;

  if (first !== first.toUpperCase() && first !== first.toLowerCase()) {
    return false;
  }

  const lower = words.map((word) => word.toLowerCase());

  switch (lower[0]) {
    case 'select':
      return lower.includes('from');
    case 'insert':
      return lower.includes('into') && words.length >= 4;
    case 'update':
      return lower.includes('set') && words.length >= 4;
    case 'delete':
      return lower[1] === 'from' && words.length >= 3;
    default:
      return false;
  }
}

/**
 * Tell whether a literal is a statement or a clause of one, such as ` WHERE id = `, that code appends to a statement.
 * @param {{ text: string }} input
 * @returns {boolean}
 */
export function isFragment({ text }) {
  if (isStatement({ text })) {
    return true;
  }

  const words = text.trim().split(/\s+/u);
  const [first = '', second = ''] = words;

  if (FRAGMENT_STARTS.has(first)) {
    return words.length >= 2;
  }

  const lower = first.toLowerCase();

  if (LOWER_PAIRS.has(`${lower} ${second.toLowerCase()}`)) {
    return true;
  }

  return first === first.toLowerCase() && ['and', 'or', 'where'].includes(lower) && OPERATOR.test(text);
}
