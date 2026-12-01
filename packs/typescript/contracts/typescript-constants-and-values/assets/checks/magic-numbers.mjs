/** Find each number other than -1, 0 and 1 that is not the whole value of a constant, a static field, an index or an object property. */
import { runCheck } from './lib/index.mjs';
import { isTestFile, listConstDeclarators, opensArray, readNumber } from './value-tokens.mjs';

const PLAIN = new Set([0, 1]);
const KEY_KINDS = new Set(['identifier', 'number', 'string']);

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * The index of the bracket that most closely encloses `index`, or -1 at the top level.
 * @param {{ code: readonly Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findEnclosing({ code, index, partners }) {
  for (let at = index - 1; at >= 0; at -= 1) {
    const partner = partners.get(at);

    if (partner !== undefined && partner > index) {
      return at;
    }

    if (partner !== undefined && partner < at) {
      at = partner;
    }
  }

  return -1;
}

/**
 * Whether the number at `index` is a whole index such as `items[2]`.
 * @param {{ code: readonly Token[], index: number }} input
 * @returns {boolean}
 */
function isIndex({ code, index }) {
  return code[index - 1]?.value === '[' && code[index + 1]?.value === ']' && !opensArray({ code, index: index - 1 });
}

/**
 * Whether the number at `index` is the whole value of a property in an object literal, such as `{ retries: 3 }`.
 * @param {{ code: readonly Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function isPropertyValue({ code, index, partners }) {
  const key = code[index - 2];
  const isKey = key !== undefined && (KEY_KINDS.has(key.kind) || key.value === ']');
  const isWhole = [',', '}'].includes(code[index + 1]?.value ?? '');

  return code[index - 1]?.value === ':' && isKey && isWhole && code[findEnclosing({ code, index, partners })]?.value === '{';
}

/**
 * Whether the number at `index` is the whole value of a static class field, such as `static readonly STEP = 2`.
 * @param {{ code: readonly Token[], index: number }} input
 * @returns {boolean}
 */
function isStaticField({ code, index }) {
  const isWhole = [';', '}'].includes(code[index + 1]?.value ?? '') || code[index + 1]?.kind === 'identifier';

  return code[index - 1]?.value === '=' && code[index - 2]?.kind === 'identifier' && code[index - 3]?.value === 'static' && isWhole;
}

/**
 * The bare numbers in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const named = new Set();
  const violations = [];

  for (const { end, start } of listConstDeclarators({ source })) {
    const isNegative = end - start === 2 && code[start].value === '-';

    if (end - start === 1 || isNegative) {
      named.add(end - 1);
    }
  }

  for (const [index, token] of code.entries()) {
    const isAllowed = named.has(index) || isIndex({ code, index }) || isPropertyValue({ code, index, partners }) || isStaticField({ code, index });

    if (token.kind === 'number' && !PLAIN.has(readNumber(token)) && !isAllowed) {
      violations.push({ label: `\`${token.value}\` is a bare number; give it a named constant that says what it means`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: isTestFile });
