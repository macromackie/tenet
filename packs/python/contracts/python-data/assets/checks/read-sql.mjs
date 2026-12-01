/** Find the strings of a source that hold the text of a SQL statement. */
import { readStringBody, walkStatements } from './lib/index.mjs';

/**
 * One SQL statement literal, possibly written as several adjacent strings. `first` and `last` are indexes into
 * `code`, `text` is the joined body and `isInterpolated` tells whether any part is an f-string with a replacement field.
 * @typedef {{ readonly first: number, readonly isInterpolated: boolean, readonly last: number, readonly offset: number, readonly text: string }} SqlString
 */

/** The statements a SQL string starts with. A word written `Select` or `Update` opens prose, never SQL. */
const STATEMENTS = [
  /^\s*select\s+(?:distinct\s+)?(?:[\w."`*{}]+(?:\([^)]*\))?(?:\s+as\s+\w+)?\s*,\s*)*[\w."`*{}]+(?:\([^)]*\))?(?:\s+as\s+\w+)?\s+from\s+[\w"`[({.]/iu,
  /^\s*insert\s+(?:or\s+\w+\s+)?into\s+\S/iu,
  /^\s*update\s+[\w."`]+\s+set\s/iu,
  /^\s*delete\s+from\s+\S/iu,
  /^\s*(?:create|alter|drop)\s+(?:unique\s+)?(?:table|index|view)\s+\S/iu,
  /^\s*truncate\s+table\s+\S/iu,
  /^\s*with\s+\w+\s+as\s*\(\s*select\s/iu,
];

/**
 * Tell whether the text of a string reads as a SQL statement.
 * @param {{ text: string }} input
 * @returns {boolean}
 */
export function isSqlText({ text }) {
  const word = /^\s*(?<word>\w+)/u.exec(text)?.groups?.word ?? '';

  return (word === word.toLowerCase() || word === word.toUpperCase()) && STATEMENTS.some((pattern) => pattern.test(text));
}

/**
 * The SQL statement literals of a source. A string that stands alone as a statement is a docstring and is left out.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly SqlString[]}
 */
export function readSqlStrings({ source }) {
  const { code } = source;
  const alone = new Set();

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      if (statement.keyword === '' && code.slice(statement.from, statement.to).every((token) => token.kind === 'string')) {
        alone.add(statement.from);
      }
    },
  });

  const found = [];

  for (let first = 0; first < code.length; first += 1) {
    if (code[first]?.kind !== 'string' || code[first - 1]?.kind === 'string') {
      continue;
    }

    let last = first;

    while (code[last + 1]?.kind === 'string') {
      last += 1;
    }

    const parts = code.slice(first, last + 1);
    const text = parts.map((token) => readStringBody({ token })).join('');
    const isInterpolated = parts.some((token) => token.prefix?.includes('f') === true && /\{(?!\{)/u.test(readStringBody({ token }).replaceAll('{{', '')));

    if (!alone.has(first) && isSqlText({ text })) {
      found.push({ first, isInterpolated, last, offset: code[first]?.start ?? 0, text });
    }
  }

  return found;
}
