/** Find each function with a cyclomatic complexity above 10 or blocks nested more than four deep. */
import { findDefinitions, runCheck } from './lib/index.mjs';
import { readNestedLines } from './function-span.mjs';

const MAX_COMPLEXITY = 10;
const MAX_DEPTH = 4;
const DECISIONS = new Set(['and', 'elif', 'except', 'for', 'if', 'or', 'while']);
const BLOCKS = new Set(['for', 'if', 'match', 'try', 'while', 'with']);

/**
 * One plus each decision of a function, outside the functions and classes nested in it.
 * @param {{ definition: import('./lib/find-definitions.mjs').Definition, source: import('./lib/read-source.mjs').Source }} input
 * @returns {number}
 */
function measureComplexity({ definition, source }) {
  const { statement } = definition;
  const nested = readNestedLines({ body: statement.body });
  let complexity = 1;

  for (const token of source.code.slice(statement.to)) {
    if (token.line > statement.endLine) {
      break;
    }

    const counted = token.kind === 'name' && !nested.has(token.line) && DECISIONS.has(token.value);

    complexity += counted ? 1 : 0;
  }

  return complexity + countCases({ body: statement.body });
}

/**
 * Count the `case` clauses in a block, outside nested functions and classes.
 * @param {{ body: readonly import('./lib/read-statements.mjs').Statement[] }} input
 * @returns {number}
 */
function countCases({ body }) {
  let count = 0;

  for (const statement of body) {
    if (statement.keyword !== 'def' && statement.keyword !== 'class') {
      count += statement.keyword === 'case' ? 1 : 0;
      count += [statement, ...statement.branches].reduce((total, clause) => total + countCases({ body: clause.body }), 0);
    }
  }

  return count;
}

/**
 * The first statement of a block that nests blocks deeper than the limit, or undefined.
 * @param {{ body: readonly import('./lib/read-statements.mjs').Statement[], depth: number }} input
 * @returns {import('./lib/read-statements.mjs').Statement | undefined}
 */
function findTooDeep({ body, depth }) {
  for (const statement of body.filter((found) => found.keyword !== 'def' && found.keyword !== 'class')) {
    const inner = BLOCKS.has(statement.keyword) ? depth + 1 : depth;

    if (inner > MAX_DEPTH) {
      return statement;
    }

    for (const clause of [statement, ...statement.branches]) {
      const found = findTooDeep({ body: clause.body, depth: inner });

      if (found !== undefined) {
        return found;
      }
    }
  }

  return undefined;
}

/**
 * The complex functions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const definition of findDefinitions({ source }).filter((found) => found.kind === 'def')) {
    const complexity = measureComplexity({ definition, source });
    const deep = findTooDeep({ body: definition.statement.body, depth: 0 });

    if (complexity > MAX_COMPLEXITY) {
      violations.push({ label: `this function has a cyclomatic complexity of ${complexity}; the limit is ${MAX_COMPLEXITY}`, offset: source.code[definition.name]?.start ?? 0 });
    }

    if (deep !== undefined) {
      violations.push({ label: `blocks nest more than ${MAX_DEPTH} deep here; return early or name a step`, offset: source.code[deep.from]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
