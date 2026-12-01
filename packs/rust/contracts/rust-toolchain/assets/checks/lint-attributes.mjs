/** Find the attributes of a source that silence lints: `allow` and `expect`, alone or inside `cfg_attr`. */
import { findAttributes } from './lib/index.mjs';

/**
 * One `allow(…)` or `expect(…)` inside an attribute. `arguments` holds the token lists between
 * its parentheses, split at top-level commas.
 * @typedef {{ readonly arguments: readonly (readonly import('./lib/tokenize-source.mjs').Token[])[], readonly attribute: import('./lib/find-items.mjs').Attribute, readonly level: string, readonly offset: number }} LintAttribute
 */

const LEVELS = new Set(['allow', 'expect']);

/**
 * Split the tokens between the parentheses at `open` into top-level arguments.
 * @param {{ open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly (readonly import('./lib/tokenize-source.mjs').Token[])[]}
 */
function splitArguments({ open, source }) {
  const { code, partners } = source;
  const close = partners.get(open) ?? open;
  const parts = [[]];

  for (let index = open + 1; index < close; index += 1) {
    const mate = partners.get(index);
    const end = mate !== undefined && mate > index ? mate : index;

    if (code[index]?.value === ',') {
      parts.push([]);
    } else {
      parts.at(-1)?.push(...code.slice(index, end + 1));
    }

    index = end;
  }

  return parts.filter((part) => part.length > 0);
}

/**
 * Every lint-silencing attribute of a source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly LintAttribute[]}
 */
export function listLintAttributes({ source }) {
  const { code } = source;
  const found = [];

  for (const attribute of findAttributes({ source })) {
    for (let index = attribute.open + 1; index < attribute.close; index += 1) {
      const token = code[index];
      const placed = index === attribute.open + 1 || (attribute.name === 'cfg_attr' && code[index - 1]?.value === ',');

      if (token !== undefined && LEVELS.has(token.value) && placed && code[index + 1]?.value === '(') {
        found.push({ arguments: splitArguments({ open: index + 1, source }), attribute, level: token.value, offset: token.start });
      }
    }
  }

  return found;
}
