/** Find each type predicate `value is Type` and each assertion signature `asserts value`. */
import { runCheck } from './lib/index.mjs';

/**
 * The type predicates and assertion signatures in one source, read from its erased types. A
 * predicate is `is` after a return-type colon and a name, and an assertion is `asserts` before a
 * name.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const [index, token] of tokens.entries()) {
    const next = tokens[index + 1];
    const previous = tokens[index - 1];
    const asserts = token.value === 'asserts' && next?.kind === 'identifier' && next.blank;
    const predicate = token.value === 'is' && previous?.kind === 'identifier' && previous.blank && tokens[index - 2]?.value === ':';

    if (token.blank && token.kind === 'identifier' && (asserts || predicate)) {
      violations.push({ label: 'this signature claims a type the compiler does not check; return a decoded value instead', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
