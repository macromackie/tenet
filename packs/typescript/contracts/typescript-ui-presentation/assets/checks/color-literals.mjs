/** Find each color literal, such as `#fff` or `rgb(`, written in a file that is not a token source. */
import { runCheck } from './lib/index.mjs';

const HEX = /(?<![\w&#])#(?:[\da-f]{8}|[\da-f]{6}|[\da-f]{4}|[\da-f]{3})(?![\w-])/giu;
const FUNCTION = /(?<![\w-])(?:hsla?|hwb|lab|lch|oklab|oklch|rgba?)\(/iu;
const TOKEN_WORDS = new Set(['theme', 'themes', 'token', 'tokens']);

/**
 * Tell whether a path is a token source: a folder or a file name made of the words `tokens` or `theme`.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
function isTokenSource({ file }) {
  return file.split('/').some((part) => part.split(/[.\-_]/u).some((word) => TOKEN_WORDS.has(word.toLowerCase())));
}

/**
 * Tell whether a string holds a hex color. A run of digits only, such as `#123`, counts when it
 * is the whole string or follows `(`, `,` or `:`, so that `Issue #123` is not a color.
 * @param {{ value: string }} input
 * @returns {boolean}
 */
function hasHexColor({ value }) {
  return [...value.matchAll(HEX)].some((match) => {
    const before = value[(match.index ?? 0) - 1] ?? '';
    const alone = value.slice(1, -1) === match[0];

    return /[a-f]/iu.test(match[0]) || alone || ['(', ',', ':'].includes(before);
  });
}

/**
 * The color literals in the strings and templates of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const texts = new Set(['jsx-string', 'string', 'template']);

  return source.code
    .filter((token) => texts.has(token.kind) && (hasHexColor({ value: token.value }) || FUNCTION.test(token.value)))
    .map((token) => ({ label: 'a color literal is written in a component; use a design token', offset: token.start }));
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') || isTokenSource({ file }) });
