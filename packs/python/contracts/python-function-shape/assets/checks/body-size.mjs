/** Find each function whose body holds more than 50 lines of code or more than 10 statements. */
import { findDefinitions, runCheck } from './lib/index.mjs';
import { readBody } from './function-span.mjs';

const MAX_LINES = 50;
const MAX_STATEMENTS = 10;
const STRUCTURE = new Set(['dedent', 'indent', 'newline']);

/**
 * Count the statements of a block, inside its blocks but not inside a nested `def` or `class`.
 * An `elif` counts, as it is an `if`; `else`, `except`, `finally` and `case` clauses do not.
 * @param {{ body: readonly import('./lib/read-statements.mjs').Statement[] }} input
 * @returns {number}
 */
function countStatements({ body }) {
  let count = 0;

  for (const statement of body) {
    const nested = statement.keyword === 'def' || statement.keyword === 'class';
    const clauses = nested ? [] : [statement, ...statement.branches];

    count += 1 + statement.branches.filter((branch) => branch.keyword === 'elif').length;
    count += clauses.reduce((total, clause) => total + countStatements({ body: clause.body }), 0);
  }

  return count;
}

/**
 * Count the lines that hold code between the first and last line of a body.
 * @param {{ body: readonly import('./lib/read-statements.mjs').Statement[], source: import('./lib/read-source.mjs').Source }} input
 * @returns {number}
 */
function countLines({ body, source }) {
  const first = body[0]?.line ?? 0;
  const last = body.at(-1)?.endLine ?? -1;
  const lines = new Set();

  for (const token of source.code.slice(body[0]?.from ?? 0)) {
    if (token.line > last) {
      break;
    }

    for (let line = Math.max(token.line, first); line <= token.endLine && !STRUCTURE.has(token.kind); line += 1) {
      lines.add(line);
    }
  }

  return lines.size;
}

/**
 * The oversized functions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const definition of findDefinitions({ source }).filter((found) => found.kind === 'def')) {
    const body = readBody({ code: source.code, statement: definition.statement });
    const lines = countLines({ body, source });
    const statements = countStatements({ body });
    const offset = source.code[definition.name]?.start ?? 0;

    if (lines > MAX_LINES || statements > MAX_STATEMENTS) {
      violations.push({ label: `this function body holds ${lines} lines of code and ${statements} statements; the limits are ${MAX_LINES} and ${MAX_STATEMENTS}`, offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
