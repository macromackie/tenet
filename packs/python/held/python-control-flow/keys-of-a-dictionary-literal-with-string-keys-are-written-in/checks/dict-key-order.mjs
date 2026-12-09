/** Find each dictionary display with plain string keys that are not in ascending code point order. */
import { readStringBody, runCheck, splitArguments, walkStatements } from './lib/index.mjs';

/**
 * Compare two strings by code point.
 * @param {{ left: string, right: string }} input
 * @returns {number} Below zero, zero or above zero.
 */
function compareCodePoints({ left, right }) {
  const a = Array.from(left, (character) => character.codePointAt(0) ?? 0);
  const b = Array.from(right, (character) => character.codePointAt(0) ?? 0);

  for (let index = 0; index < Math.min(a.length, b.length); index += 1) {
    if (a[index] !== b[index]) {
      return (a[index] ?? 0) - (b[index] ?? 0);
    }
  }

  return a.length - b.length;
}

/**
 * The keys of a dictionary display at `open`, with the token of each, or undefined when it is
 * not a display whose keys are all plain string literals.
 * @param {{ open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { key: string, token: import('./lib/tokenize-source.mjs').Token }[] | undefined}
 */
function readKeys({ open, source }) {
  const { code, partners } = source;
  const keys = [];

  for (const part of splitArguments({ code, open, partners })) {
    const token = code[part.from];
    const key = token?.kind === 'string' && /^[ru]?$/u.test(token.prefix ?? '') ? readStringBody({ token }) : undefined;

    if (token === undefined || key === undefined || key.includes('\\') || code[part.from + 1]?.value !== ':') {
      return undefined;
    }

    keys.push({ key, token });
  }

  return keys.length > 1 ? keys : undefined;
}

/**
 * The unordered dictionaries of one source. Mapping patterns of `case` clauses are not displays.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      for (let open = statement.from; open < statement.to && statement.keyword !== 'case'; open += 1) {
        const keys = source.code[open]?.value === '{' ? readKeys({ open, source }) : undefined;
        const unordered = keys?.find((entry, index) => index > 0 && compareCodePoints({ left: keys[index - 1]?.key ?? '', right: entry.key }) > 0);

        if (unordered !== undefined) {
          violations.push({ label: `the key ${unordered.token.value} is out of order; sort the keys of this dictionary`, offset: unordered.token.start });
        }
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
