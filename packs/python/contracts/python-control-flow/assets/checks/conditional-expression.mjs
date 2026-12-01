/** Find each conditional expression: an `if` inside a statement with an `else` at its own depth. */
import { runCheck, walkStatements } from './lib/index.mjs';

/**
 * Tell whether the `if` at `index` has an `else` after it at the same depth, before the
 * bracket that holds it closes or the statement ends.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source, to: number }} input
 * @returns {boolean}
 */
function hasElse({ index, source, to }) {
  const { code, partners } = source;

  for (let position = index + 1; position < to; position += 1) {
    const token = code[position];

    if (token?.kind === 'operator' && [')', ']', '}'].includes(token.value)) {
      return false;
    }

    if (token?.kind === 'operator' && ['(', '[', '{'].includes(token.value)) {
      position = partners.get(position) ?? to;
    } else if (token?.kind === 'name' && token.value === 'else') {
      return true;
    }
  }

  return false;
}

/**
 * The conditional expressions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      for (let index = statement.from + 1; index < statement.to; index += 1) {
        const token = code[index];

        if (token?.kind === 'name' && token.value === 'if' && hasElse({ index, source, to: statement.to })) {
          violations.push({ label: 'this is a conditional expression; write an `if` statement or name the choice as a function', offset: token.start });
        }
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
