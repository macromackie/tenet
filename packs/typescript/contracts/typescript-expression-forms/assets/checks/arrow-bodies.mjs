/** Find each arrow function whose block body holds only `return` with a value. */
import { runCheck, splitStatements } from './lib/index.mjs';

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const close = partners.get(index + 1);

    if (token.value !== '=>' || code[index + 1]?.value !== '{' || close === undefined) {
      continue;
    }

    const statements = splitStatements({ code, end: close, partners, start: index + 2, text });
    const [only] = statements;
    const value = only === undefined ? undefined : code[only.start + 1];
    const returnsValue = only !== undefined && code[only.start]?.value === 'return' && value !== undefined && value.value !== ';' && only.start + 1 < close;

    if (statements.length === 1 && returnsValue) {
      violations.push({ label: 'this arrow function only returns a value; write the value as its body', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
