/** Find each SQL statement built by f-string, `%`, `.format` or concatenation instead of being one literal with bound values. */
import { runCheck } from './lib/index.mjs';
import { readSqlStrings } from './read-sql.mjs';

/**
 * The index after the closing brackets that wrap only a literal, so `("a" "b").format(x)` is seen as a call on the literal.
 * @param {{ first: number, last: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {{ end: number, start: number }}
 */
function unwrap({ first, last, source }) {
  const { code, partners } = source;
  let start = first;
  let end = last;

  while (code[start - 1]?.value === '(' && code[end + 1]?.value === ')' && partners.get(start - 1) === end + 1) {
    start -= 1;
    end += 1;
  }

  return { end, start };
}

/**
 * The SQL statements of one source that are built from values.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const label = 'this SQL statement is built from values; write one whole literal and bind the values as parameters';
  const violations = [];

  for (const literal of readSqlStrings({ source })) {
    const { end, start } = unwrap({ first: literal.first, last: literal.last, source });
    const after = code[end + 1];
    const before = code[start - 1];
    const isFormatted = after?.value === '%' || (after?.value === '.' && code[end + 2]?.value === 'format' && code[end + 3]?.value === '(');
    const isJoined = (after?.value === '+' && code[end + 2]?.kind !== 'string') || (before?.value === '+' && code[start - 2]?.kind !== 'string');

    if (literal.isInterpolated || isFormatted || isJoined) {
      violations.push({ label, offset: literal.offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
