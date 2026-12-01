/** Find each public function of a library crate whose `Result` error is a `String`, a `&str` or a `Box<dyn …>`. */
import { findItems, findPackage, joinPath, readCargo, runCheck, skipAngles } from './lib/index.mjs';

/** @typedef {readonly import('./lib/tokenize-source.mjs').Token[]} Tokens */

/**
 * The tokens of the second type argument of the `Result<` that opens at `open`, or none.
 * @param {{ code: Tokens, open: number }} input
 * @returns {Tokens}
 */
function readErrorType({ code, open }) {
  const close = skipAngles({ code, index: open }) - 1;
  let depth = 0;

  for (let index = open + 1; index < close; index += 1) {
    const value = code[index]?.value ?? '';

    depth += ({ '(': 1, ')': -1, '<': 1, '>': -1, '>>': -2, '[': 1, ']': -1 })[value] ?? 0;

    if (depth === 0 && value === ',') {
      return code.slice(index + 1, close);
    }
  }

  return [];
}

/**
 * Tell whether an error type is untyped: `String`, a `&str` or a `Box<dyn …>`.
 * @param {{ error: Tokens }} input
 * @returns {boolean}
 */
function isUntyped({ error }) {
  const words = error.filter((token) => token.kind !== 'lifetime').map((token) => token.value);

  return words.join(' ') === 'String' || words.join(' ') === '& str' || (words[0] === 'Box' && words[2] === 'dyn');
}

/**
 * The public functions of one library source that return an untyped error.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const found = findPackage({ file: source.path, packages: (await readCargo({ scope })).packages });
  const src = joinPath({ folder: found?.folder ?? '', relative: 'src/' });
  const library = found !== undefined && found.library !== '' && source.path.startsWith(src) && !source.path.startsWith(`${src}bin/`) && source.path !== `${src}main.rs`;
  const { code } = source;
  const violations = [];

  for (const item of library ? findItems({ source }).filter((entry) => entry.kind === 'fn' && entry.visibility === 'pub') : []) {
    const signatureEnd = item.body === -1 ? item.end : item.body;

    for (let index = item.keyword; index < signatureEnd; index += 1) {
      if (code[index]?.value === 'Result' && code[index + 1]?.value === '<' && isUntyped({ error: readErrorType({ code, open: index + 1 }) })) {
        violations.push({ label: `\`${item.name}\` returns an untyped error; return a typed error enum`, offset: code[index]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
