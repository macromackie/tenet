/** Find each HTTP method literal that is compared with a method. */
import { runCheck } from './lib/index.mjs';
import { isTestFile, opensArray, readChainAfter, readChainBefore } from './value-tokens.mjs';

const METHODS = new Set(['CONNECT', 'DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT', 'TRACE']);
const EQUALITIES = new Set(['!=', '!==', '==', '===']);
const METHOD_NAME = /method/iu;
const SET_FILE = /(?:^|\/)http-method\.[^/]+$/u;

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * Whether a token is a string literal that spells an HTTP method in capitals.
 * @param {Token | undefined} token
 * @returns {boolean}
 */
function isMethodLiteral(token) {
  return token?.kind === 'string' && METHODS.has(token.value.slice(1, -1));
}

/**
 * Whether any of these names mentions a method.
 * @param {readonly string[]} names
 * @returns {boolean}
 */
function namesMethod(names) {
  return names.some((name) => METHOD_NAME.test(name));
}

/**
 * The method literals in one source that are compared with a method: by `===` and the like, as
 * a `case` of a `switch` on a method, or in a list searched for a method by `includes` or `has`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const flagged = new Set();

  for (const [index, token] of code.entries()) {
    const isComparedAfter = EQUALITIES.has(code[index - 1]?.value ?? '') && namesMethod(readChainBefore({ code, index: index - 1, partners }));
    const isComparedBefore = EQUALITIES.has(code[index + 1]?.value ?? '') && namesMethod(readChainAfter({ code, index: index + 2, partners }));

    if (isMethodLiteral(token) && (isComparedAfter || isComparedBefore)) {
      flagged.add(index);
    }

    if (token.value === 'switch' && code[index + 1]?.value === '(') {
      const close = partners.get(index + 1) ?? index + 1;
      const bodyEnd = partners.get(close + 1) ?? close + 1;
      const isOnMethod = namesMethod(code.slice(index + 2, close).map((part) => part.value));

      for (let at = close + 2; isOnMethod && at < bodyEnd; at += 1) {
        if (code[at].value === 'case' && isMethodLiteral(code[at + 1])) {
          flagged.add(at + 1);
        }
      }
    }

    if (token.value === '[' && opensArray({ code, index })) {
      const close = partners.get(index) ?? index;
      const isNewSet = code[index - 1]?.value === '(' && code[index - 2]?.value === 'Set' && code[index - 3]?.value === 'new';
      const searchAt = isNewSet ? close + 1 : close;
      const isSearch = code[searchAt + 1]?.value === '.' && ['has', 'includes'].includes(code[searchAt + 2]?.value ?? '') && code[searchAt + 3]?.value === '(';
      const argumentsEnd = partners.get(searchAt + 3) ?? searchAt + 3;
      const isOfMethod = isSearch && namesMethod(code.slice(searchAt + 4, argumentsEnd).map((part) => part.value));

      for (let at = index + 1; isOfMethod && at < close; at += 1) {
        if (isMethodLiteral(code[at])) {
          flagged.add(at);
        }
      }
    }
  }

  return [...flagged].toSorted((left, right) => left - right).map((index) => ({
    label: `${code[index].value} is a bare method literal; compare through the declared method set`,
    offset: code[index].start,
  }));
}

await runCheck({ inspect, skip: (file) => isTestFile(file) || SET_FILE.test(file) });
