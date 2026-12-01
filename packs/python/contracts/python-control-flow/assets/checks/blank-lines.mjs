/** Find each control-flow statement, `return` or `raise` that touches a neighbor without a blank line. */
import { runCheck, walkStatements } from './lib/index.mjs';

/** @typedef {import('./lib/read-statements.mjs').Statement} Statement */

const SET_APART = new Set(['for', 'if', 'match', 'raise', 'return', 'try', 'while']);

/**
 * Tell whether a statement is a docstring: a simple statement of strings that opens its block.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, statement: Statement }} input
 * @returns {boolean}
 */
function isDocstring({ code, index, statement }) {
  return index === 0 && !statement.compound && code.slice(statement.from, statement.to).every((token) => token.kind === 'string');
}

/**
 * Tell whether a blank line lies strictly between two lines.
 * @param {{ after: number, before: number, lines: readonly string[] }} input
 * @returns {boolean}
 */
function hasBlankBetween({ after, before, lines }) {
  return lines.slice(after, before - 1).some((line) => line.trim() === '');
}

/**
 * The statements of one block that touch a neighbor.
 * @param {{ block: readonly Statement[], code: readonly import('./lib/tokenize-source.mjs').Token[], lines: readonly string[] }} input
 * @returns {readonly Statement[]}
 */
function findCrowded({ block, code, lines }) {
  const statements = block.filter((statement, index) => !isDocstring({ code, index, statement }));
  const crowded = [];

  for (const [index, statement] of statements.entries()) {
    const previous = statements[index - 1];
    const next = statements[index + 1];
    const nextLine = next?.decorators[0]?.line ?? next?.line ?? 0;
    const crowdsPrevious = previous !== undefined && !hasBlankBetween({ after: previous.endLine, before: statement.line, lines });
    const crowdsNext = next !== undefined && !hasBlankBetween({ after: statement.endLine, before: nextLine, lines });

    if (SET_APART.has(statement.keyword) && (crowdsPrevious || crowdsNext)) {
      crowded.push(statement);
    }
  }

  return crowded;
}

/**
 * The crowded statements of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const lines = source.text.split('\n');
  const blocks = [source.statements];

  walkStatements({ statements: source.statements, visit: ({ statement }) => blocks.push(statement.body) });

  return blocks.flatMap((block) => findCrowded({ block, code, lines })).map((statement) => ({
    label: `set this \`${statement.keyword}\` apart from its neighbors with a blank line`,
    offset: code[statement.from]?.start ?? 0,
  }));
}

await runCheck({ inspect });
