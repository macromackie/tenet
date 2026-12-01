/** Find each `elif` or `else` that follows a branch whose last statement leaves. */
import { runCheck, walkStatements } from './lib/index.mjs';

const LEAVES = new Set(['break', 'continue', 'raise', 'return']);

/**
 * The needless continuations of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      const clauses = statement.keyword === 'if' ? [statement, ...statement.branches] : [];
      const after = clauses.findIndex((clause, index) => index < clauses.length - 1 && LEAVES.has(clause.body.at(-1)?.keyword ?? ''));
      const next = clauses[after + 1];

      if (after !== -1 && next !== undefined) {
        violations.push({ label: `the branch before this \`${next.keyword}\` already leaves; drop the \`${next.keyword}\` and dedent its body`, offset: source.code[next.from]?.start ?? 0 });
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
