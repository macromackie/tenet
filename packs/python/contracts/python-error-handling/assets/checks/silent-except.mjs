/** Find each `except` block whose body is only `pass` or `...`, and each call of `contextlib.suppress`. */
import { findImports, runCheck, walkStatements } from './lib/index.mjs';

/**
 * Tell whether a block is one `pass` or `...` statement.
 * @param {{ body: readonly import('./lib/read-statements.mjs').Statement[], code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isSilent({ body, code }) {
  const [only] = body;

  return body.length === 1 && only !== undefined && only.to - only.from === 1 && ['...', 'pass'].includes(code[only.from]?.value ?? '');
}

/**
 * The offsets of each call of `suppress` from `contextlib`, under any name it is imported as.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly number[]}
 */
function findSuppressCalls({ source }) {
  const bindings = findImports({ source }).filter((binding) => binding.module === 'contextlib');
  const direct = new Set(bindings.filter((binding) => binding.name === 'suppress').map((binding) => binding.bound));
  const modules = new Set(bindings.filter((binding) => binding.name === '').map((binding) => binding.bound));
  const { code } = source;
  const offsets = [];

  for (const [index, token] of code.entries()) {
    const called = token.kind === 'name' && code[index + 1]?.value === '(';
    const attribute = code[index - 1]?.value === '.';
    const viaModule = token.value === 'suppress' && attribute && modules.has(code[index - 2]?.value ?? '');

    if (called && ((direct.has(token.value) && !attribute) || viaModule)) {
      offsets.push(token.start);
    }
  }

  return offsets;
}

/**
 * The silent handlers of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      if (statement.keyword === 'except' && isSilent({ body: statement.body, code })) {
        violations.push({ label: 'this `except` block only passes, so the error disappears; re-raise, translate or record it', offset: code[statement.from]?.start ?? 0 });
      }
    },
  });

  for (const offset of findSuppressCalls({ source })) {
    violations.push({ label: '`contextlib.suppress` hides the error; let it propagate or handle it in an `except` block', offset });
  }

  return violations;
}

await runCheck({ inspect });
