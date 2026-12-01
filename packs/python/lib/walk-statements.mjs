/** @typedef {import('./read-statements.mjs').Statement} Statement */

/**
 * @typedef {{ readonly statements: readonly Statement[], readonly visit: (input: { ancestors: readonly Statement[], statement: Statement }) => void }} WalkStatementsInput
 */

/**
 * Visit every statement depth first in source order: each statement, then its body, then each
 * of its branches and their bodies. `ancestors` lists the compound statements that hold it,
 * outermost first; a branch's ancestors are those of its head.
 * @param {WalkStatementsInput} input The statements and the visitor.
 */
export function walkStatements({ statements, visit }) {
  walk({ ancestors: [], statements, visit });
}

/**
 * @param {{ ancestors: readonly Statement[], statements: readonly Statement[], visit: WalkStatementsInput['visit'] }} input
 */
function walk({ ancestors, statements, visit }) {
  for (const statement of statements) {
    for (const clause of [statement, ...statement.branches]) {
      visit({ ancestors, statement: clause });
      walk({ ancestors: [...ancestors, clause], statements: clause.body, visit });
    }
  }
}
