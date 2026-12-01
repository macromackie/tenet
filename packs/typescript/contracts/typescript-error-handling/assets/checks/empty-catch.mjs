/** Find each `catch` block of a `try` statement that holds no statement. */
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether the `catch` at `index` follows the block of a `try`, rather than naming a method.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function followsTry({ code, index, partners }) {
  const open = partners.get(index - 1);

  return code[index - 1]?.value === '}' && open !== undefined && code[open - 1]?.value === 'try';
}

/**
 * The empty catch blocks in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.kind !== 'identifier' || token.value !== 'catch' || !followsTry({ code, index, partners })) {
      continue;
    }

    const binding = code[index + 1]?.value === '(' ? (partners.get(index + 1) ?? index) : index;
    const open = binding + 1;

    if (code[open]?.value === '{' && partners.get(open) === open + 1) {
      violations.push({ label: 'this `catch` block is empty, so the error disappears; handle it, rethrow it or record it', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
