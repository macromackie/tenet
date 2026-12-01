/** Find each `any` type: an identifier `any` that type stripping erased and that names no property. */
import { runCheck } from './lib/index.mjs';

const PROPERTY_FOLLOWERS = new Set(['(', ':', '<']);

/**
 * The `any` types in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const [index, token] of tokens.entries()) {
    if (token.kind !== 'identifier' || token.value !== 'any' || !token.blank) {
      continue;
    }

    const next = tokens[index + 1]?.value ?? '';
    const optional = next === '?' && PROPERTY_FOLLOWERS.has(tokens[index + 2]?.value ?? '');
    const member = tokens[index - 1]?.value === '.';

    if (!PROPERTY_FOLLOWERS.has(next) && !optional && !member) {
      violations.push({ label: 'the type `any` turns off type checking here; use `unknown` and narrow it', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
