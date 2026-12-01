/** Find each function whose body holds more than 10 statements, nested statements included. */
import { findFunctions, runCheck, splitStatements } from './lib/index.mjs';

const MAX_STATEMENTS = 10;

/**
 * Tell whether a statement is part of the one before it: the `if` of an `else if`, or the braces of
 * a `case` body, which hold the case's statements.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, isCase: boolean }} input
 * @returns {boolean}
 */
function continuesStatement({ code, index, isCase }) {
  const isElseIf = code[index]?.value === 'if' && code[index - 1]?.value === 'else';
  const isCaseBlock = isCase && code[index]?.value === '{' && code[index - 1]?.value === ':';

  return isElseIf || isCaseBlock;
}

/**
 * The number of statements in a token range, with the statements of nested blocks. A nested
 * function's body is not a nested block, so it counts only for that function.
 * @param {{ end: number, isCase?: boolean, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {number}
 */
function countStatements({ end, isCase = false, source, start }) {
  const { code, partners, text } = source;
  let count = 0;

  for (const statement of splitStatements({ code, end, partners, start, text })) {
    count += continuesStatement({ code, index: statement.start, isCase }) ? 0 : 1;

    for (const body of statement.bodies) {
      count += countStatements({ end: body.end, isCase: code[statement.start]?.value === 'switch', source, start: body.start });
    }
  }

  return count;
}

/**
 * The functions in one source with too many statements.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const found of findFunctions({ source }).filter((entry) => entry.bodyClose !== -1)) {
    const count = countStatements({ end: found.bodyClose, source, start: found.body + 1 });

    if (count > MAX_STATEMENTS) {
      violations.push({ label: `this function body holds ${count} statements; keep it to ${MAX_STATEMENTS} by naming its steps`, offset: source.code[found.name]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
