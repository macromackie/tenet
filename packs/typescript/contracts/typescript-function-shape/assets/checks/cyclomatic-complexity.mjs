/** Find each function whose cyclomatic complexity is above 10. */
import { findFunctions, runCheck } from './lib/index.mjs';

const MAX_COMPLEXITY = 10;
const BRANCH_WORDS = new Set(['case', 'catch', 'for', 'if', 'while']);
const BRANCH_OPERATORS = new Set(['&&', '&&=', '?', '??', '??=', '||', '||=']);

/**
 * Tell whether a code token adds a path: a branching keyword or a branching operator.
 * @param {{ previous: import('./lib/tokenize-source.mjs').Token | undefined, token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {boolean}
 */
function isBranch({ previous, token }) {
  if (token.kind === 'identifier') {
    return BRANCH_WORDS.has(token.value) && previous?.value !== '.';
  }

  return token.kind === 'punctuator' && BRANCH_OPERATORS.has(token.value);
}

/**
 * The functions in one source whose complexity is above the limit. Nested functions count on
 * their own.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const functions = findFunctions({ source });
  const violations = [];

  for (const found of functions) {
    const nested = functions.filter((other) => other !== found && other.open > found.body && other.end <= found.end);
    let complexity = 1;

    for (let index = found.body; index < found.end; index += 1) {
      const inner = nested.find((other) => other.open === index);
      const token = code[index];

      if (inner !== undefined) {
        index = inner.end - 1;
      } else if (token !== undefined && isBranch({ previous: code[index - 1], token })) {
        complexity += 1;
      }
    }

    if (complexity > MAX_COMPLEXITY) {
      violations.push({ label: `this function has a cyclomatic complexity of ${complexity}; keep it to ${MAX_COMPLEXITY} by naming its branches`, offset: code[found.name]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
