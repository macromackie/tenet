/** Find each type assertion written with `as`, except `as const`. */
import { runCheck } from './lib/index.mjs';

const IMPORT_WORDS = new Set(['export', 'import', 'type']);
const NO_OPERAND = new Set(['{', ';', ',', '(', '.', '?.']);
const NO_TYPE = new Set([':', '?', ';', ',', '}', ')', '=']);

/**
 * Tell whether the `as` at `index` renames a name in an import or export list, such as
 * `import type { Invoice as Bill }`, or follows `*` in `export type * as billing`.
 * @param {{ index: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function renamesImport({ index, tokens }) {
  if (tokens[index - 1]?.value === '*') {
    return true;
  }

  let cursor = index - 1;

  while (cursor >= 0 && (tokens[cursor]?.kind === 'identifier' || tokens[cursor]?.value === ',')) {
    cursor -= 1;
  }

  return tokens[cursor]?.value === '{' && IMPORT_WORDS.has(tokens[cursor - 1]?.value ?? '');
}

/**
 * Tell whether the `as` at `index` remaps a key in a mapped type, such as
 * `[Key in keyof Invoice as Uppercase<Key>]`.
 * @param {{ index: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function remapsKey({ index, tokens }) {
  let depth = 0;
  let sawIn = false;

  for (let cursor = index - 1; cursor >= 0; cursor -= 1) {
    const value = tokens[cursor]?.value ?? '';

    if ([')', ']', '}', '>'].includes(value)) {
      depth += 1;
    } else if (['(', '[', '{', '<'].includes(value)) {
      if (depth === 0) {
        return value === '[' && sawIn;
      }

      depth -= 1;
    } else if (value === 'in' && depth === 0) {
      sawIn = true;
    } else if (value === ';' && depth === 0) {
      return false;
    }
  }

  return false;
}

/**
 * The `as` assertions in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const [index, token] of tokens.entries()) {
    const assertion = token.kind === 'identifier' && token.value === 'as' && token.blank;

    if (!assertion || tokens[index + 1]?.value === 'const') {
      continue;
    }

    // A name written `as` is a member, not an assertion: it has no operand before it or no type after it.
    if (NO_OPERAND.has(tokens[index - 1]?.value ?? '{') || NO_TYPE.has(tokens[index + 1]?.value ?? ';')) {
      continue;
    }

    if (!renamesImport({ index, tokens }) && !remapsKey({ index, tokens })) {
      violations.push({ label: '`as` tells the compiler a type it cannot check; narrow the value with a check instead', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
