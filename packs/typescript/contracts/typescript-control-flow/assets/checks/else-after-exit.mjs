/** Find each `else` that follows a branch whose last statement is `return`, `throw`, `break` or `continue`. */
import { listBlockStatements, listIfs } from './if-statements.mjs';
import { runCheck } from './lib/index.mjs';

const EXITS = new Set(['break', 'continue', 'return', 'throw']);

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const statement of listIfs({ source })) {
    const { body } = statement;
    const last = body.block ? listBlockStatements({ body, source }).at(-1) : { start: body.start };
    const word = last === undefined ? undefined : code[last.start]?.value;

    if (statement.elseAt !== -1 && word !== undefined && EXITS.has(word)) {
      violations.push({ label: `\`else\` follows a branch that ends in \`${word}\`; write its body after the \`if\``, offset: code[statement.elseAt]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
