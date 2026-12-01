/** Find each name that holds a `Map` or `Set` and does not end with a plural noun. */
import { runCheck, splitWords } from './lib/index.mjs';
import { isPlural } from './name-words.mjs';

const COLLECTIONS = new Set(['Map', 'ReadonlyMap', 'ReadonlySet', 'Set', 'WeakMap', 'WeakSet']);

/**
 * Tell whether the name at `index` is annotated with, or initialized to, a map or set.
 * @param {{ index: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function holdsCollection({ index, tokens }) {
  const colon = tokens[index + 1]?.value === '?' ? index + 2 : index + 1;
  const annotated = tokens[colon]?.value === ':' && COLLECTIONS.has(tokens[colon + 1]?.value ?? '') && tokens[colon + 2]?.value === '<';
  const created = tokens[index + 1]?.value === '=' && tokens[index + 2]?.value === 'new' && COLLECTIONS.has(tokens[index + 3]?.value ?? '');

  return annotated || created;
}

/**
 * The collection names in one source that are not plural.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const [index, token] of tokens.entries()) {
    const word = splitWords({ name: token.value }).at(-1) ?? '';

    if (token.kind === 'identifier' && tokens[index - 1]?.value !== '.' && holdsCollection({ index, tokens }) && !isPlural({ word })) {
      violations.push({ label: `\`${token.value}\` holds a map or set, so end its name with a plural noun such as \`orders\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
