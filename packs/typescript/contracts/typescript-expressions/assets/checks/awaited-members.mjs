/** Find each member read straight from an `await` or `yield*` value, such as `(await load()).total`. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { isCallParen, listParameterLists } from './call-parens.mjs';

const READS = new Set(['.', '?.', '[']);

/**
 * The groups of one source that open with `await` or `yield *` and are read right after they close.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const parameterLists = listParameterLists({ functions: findFunctions({ source }) });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const close = partners.get(index);
    const head = code[index + 1]?.value;
    const delegating = head === 'yield' && code[index + 2]?.value === '*';
    const group = token.value === '(' && close !== undefined && close > index && !parameterLists.has(index) && !isCallParen({ code, index, parameterLists });

    if (group && (head === 'await' || delegating) && READS.has(code[close + 1]?.value ?? '')) {
      violations.push({ label: 'a member is read from an awaited value; bind the value to a name first', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
