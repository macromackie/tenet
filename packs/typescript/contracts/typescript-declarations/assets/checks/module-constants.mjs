/** The module-level constants of a source with the initializer each one holds. */
import { breaksStatement } from './lib/index.mjs';
import { readAllTokens } from './type-tokens.mjs';

const LEFT_OUT_FILE = /(?:\.(?:spec|test)\.[cm]?[jt]sx?$|(?:^|\/)(?:__tests__|scripts|test|testing|tests)\/)/u;

/**
 * Tell whether a file is a test file or a script, which the module-state checks leave out: a test
 * builds its fixtures at the top level, and a script's top level is its program.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
export function isLeftOut({ file }) {
  return LEFT_OUT_FILE.test(file);
}

/**
 * One module-level constant: its name token, the tokens of its annotation, and the index in
 * `all` of the first token of its initializer.
 * @typedef {{ readonly annotation: readonly import('./lib/tokenize-source.mjs').Token[], readonly init: number, readonly name: import('./lib/tokenize-source.mjs').Token }} ModuleConstant
 */

/**
 * The module-level `const name = ...` declarations of one source, in source order, and the
 * tokens they sit in.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {{ all: readonly import('./lib/tokenize-source.mjs').Token[], constants: readonly ModuleConstant[], partners: ReadonlyMap<number, number> }}
 */
export function listModuleConstants({ source }) {
  const { all, partners } = readAllTokens({ source });
  const constants = [];
  let at = 0;

  while (at < all.length) {
    const token = all[at];
    const mate = partners.get(at);
    const name = all[at + 1];

    if (token?.value === 'const' && !token.blank && all[at - 1]?.value !== '.' && name?.kind === 'identifier' && !name.blank) {
      let equals = at + 2;

      while (equals < all.length && all[equals]?.blank === true) {
        equals += 1;
      }

      if (all[equals]?.value === '=') {
        constants.push({ annotation: all.slice(at + 2, equals), init: equals + 1, name });
      }
    }

    at = mate !== undefined && mate > at ? mate + 1 : at + 1;
  }

  return { all, constants, partners };
}

/**
 * Tell whether the expression that ends at `close` stops there: the statement ends, or a type
 * assertion follows, so nothing is called, indexed or combined with it.
 * @param {{ all: readonly import('./lib/tokenize-source.mjs').Token[], close: number, text: string }} input
 * @returns {boolean}
 */
export function endsExpression({ all, close, text }) {
  const next = all[close + 1];

  return next === undefined || next.value === ';' || next.blank || breaksStatement({ next, previous: all[close], text });
}
