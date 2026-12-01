/** Find each module-level constant built by arithmetic on a bare number. */
import { runCheck } from './lib/index.mjs';
import { isTestFile, listConstDeclarators, readNumber } from './value-tokens.mjs';

const ARITHMETIC = new Set(['%', '*', '**', '+', '-', '/', '<<', '>>', '>>>']);
const OPERAND_ENDS = new Set([')', ']']);
const FUNCTION_WORDS = new Set(['=>', 'class', 'function']);
const PLAIN = new Set([0, 1]);

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * Whether a token is a number other than 0 and 1.
 * @param {Token | undefined} token
 * @returns {boolean}
 */
function isBareNumber(token) {
  return token?.kind === 'number' && !PLAIN.has(readNumber(token));
}

/**
 * Whether the operator at `index` is binary: the token before it ends an operand.
 * @param {{ code: readonly Token[], index: number }} input
 * @returns {boolean}
 */
function isBinary({ code, index }) {
  const previous = code[index - 1];

  return previous !== undefined && (['identifier', 'number', 'string'].includes(previous.kind) || OPERAND_ENDS.has(previous.value));
}

/**
 * The module-level constants in one source whose initializer does arithmetic on a bare number.
 * An initializer that holds a function is a function, not a derived constant.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const { end, isModuleLevel, start } of listConstDeclarators({ source })) {
    const tokens = code.slice(start, end);

    if (!isModuleLevel || tokens.some((token) => FUNCTION_WORDS.has(token.value))) {
      continue;
    }

    for (let at = start; at < end; at += 1) {
      const isOperator = ARITHMETIC.has(code[at].value) && code[at].kind === 'punctuator' && isBinary({ code, index: at });

      if (isOperator && (isBareNumber(code[at - 1]) || isBareNumber(code[at + 1]))) {
        violations.push({ label: 'this constant is arithmetic on bare numbers; build it from named constants', offset: code[start].start });

        break;
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: isTestFile });
