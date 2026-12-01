/** Find each `var`, and each `let` without a value or with `null` or `undefined` as its value. */
import { runCheck } from './lib/index.mjs';
import { listDeclarations } from './declarators.mjs';

const EMPTY_VALUES = new Set(['null', 'undefined']);

/**
 * The declarations in one source that break the clause.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const { declarators, keyword } of listDeclarations({ source })) {
    const word = code[keyword];

    if (word?.value === 'var') {
      violations.push({ label: 'declare with `const`, or `let` when a loop carries the value; `var` is scoped to the function', offset: word.start });
    }

    for (const { init, iterates, start } of word?.value === 'let' ? declarators : []) {
      const empty = init !== undefined && init.end === init.start + 1 && EMPTY_VALUES.has(code[init.start]?.value ?? '');

      if ((init === undefined && !iterates) || empty) {
        violations.push({ label: '`let` needs a value that is not `null` or `undefined`; compute the value where it is declared', offset: code[start]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
