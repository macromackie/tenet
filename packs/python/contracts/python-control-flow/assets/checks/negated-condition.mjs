/** Find each `if` with an `else` whose whole condition is negated, and each loop body that ends with `continue`. */
import { runCheck, walkStatements } from './lib/index.mjs';
import { readTopLevel } from './read-conditions.mjs';

/**
 * Tell whether an `if` condition is negated as a whole: a leading `not` with no `and` or `or`
 * after it, or a single `!=` comparison.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: import('./lib/read-statements.mjs').Statement }} input
 * @returns {boolean}
 */
function isNegated({ source, statement }) {
  const top = readTopLevel({ source, statement }).map((index) => source.code[index]?.value ?? '');
  const joined = top.some((value) => ['and', 'if', 'or'].includes(value));
  const comparisons = top.filter((value) => ['!=', '<', '<=', '==', '>', '>=', 'in', 'is'].includes(value));

  return !joined && (top[0] === 'not' || (comparisons.length === 1 && comparisons[0] === '!='));
}

/**
 * The negated conditions and trailing `continue` statements of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      const onlyElse = statement.branches.length === 1 && statement.branches[0]?.keyword === 'else';
      const last = statement.body.at(-1);

      if (statement.keyword === 'if' && onlyElse && isNegated({ source, statement })) {
        violations.push({ label: 'this condition is negated and has an `else`; swap the branches and drop the negation', offset: code[statement.from]?.start ?? 0 });
      }

      if ((statement.keyword === 'for' || statement.keyword === 'while') && last?.keyword === 'continue') {
        violations.push({ label: 'this `continue` ends the loop body, so it does nothing; remove it', offset: code[last.from]?.start ?? 0 });
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
