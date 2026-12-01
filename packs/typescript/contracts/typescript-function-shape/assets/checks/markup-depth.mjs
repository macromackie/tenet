/** Find each element of markup that nests more than six elements deep. */
import { runCheck } from './lib/index.mjs';

const MAX_DEPTH = 6;

/**
 * The elements in one source that sit deeper than the limit. Each element on the stack counts,
 * also across `{...}` expressions, and a fragment `<>` does not.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const stack = [];
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.kind !== 'jsx') {
      continue;
    }

    if (token.value === '<') {
      const isElement = code[index + 1]?.kind === 'jsx-tag';

      stack.push(isElement);

      if (isElement && stack.filter(Boolean).length === MAX_DEPTH + 1) {
        violations.push({ label: `this element nests ${MAX_DEPTH + 1} elements deep; name the inner markup as a component`, offset: token.start });
      }
    } else if (token.value === '/>' || token.value === '</') {
      stack.pop();
    }
  }

  return violations;
}

await runCheck({ inspect });
