/** Find each `else` that follows a branch whose last statement is `return`, `break` or `continue`. */
import { splitStatements } from './blocks.mjs';
import { runCheck } from './lib/index.mjs';

const LEAVING = new Set(['break', 'continue', 'return']);

/**
 * The `else` tokens of one source that follow a leaving branch.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const open = code[index - 1]?.value === '}' ? partners.get(index - 1) : undefined;
    const last = token.value === 'else' && open !== undefined ? splitStatements({ open, source }).at(-1) : undefined;
    const word = last === undefined ? undefined : code[last.head];

    if (word !== undefined && LEAVING.has(word.value)) {
      violations.push({ label: `\`else\` follows a branch that ends with \`${word.value}\`; drop the \`else\` and write its body after the \`if\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
