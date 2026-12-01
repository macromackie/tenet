/** Find each `if`, `match`, `&&` and `||` in the body of a test function. */
import { findTestFunctions } from './test-functions.mjs';
import { runCheck } from './lib/index.mjs';

const BRANCHES = new Set(['if', 'match']);
const OPERATORS = new Set(['&&', '||']);
const BEFORE_OPERAND = new Set(['async', 'break', 'continue', 'else', 'if', 'in', 'let', 'loop', 'match', 'move', 'mut', 'return', 'unsafe', 'while', 'yield']);
const OPERAND_ENDS = new Set([')', ']', '}', '?']);

/**
 * Tell whether the token before an operator ends an operand, so that `&&` and `||` join two
 * values; otherwise they are a reference to a reference or a closure without parameters.
 * @param {{ previous: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function endsOperand({ previous }) {
  if (previous === undefined) {
    return false;
  }

  if (previous.kind === 'identifier') {
    return !BEFORE_OPERAND.has(previous.value);
  }

  return ['char', 'number', 'string'].includes(previous.kind) || OPERAND_ENDS.has(previous.value);
}

/**
 * The branches inside the test functions of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const test of findTestFunctions({ source })) {
    for (let index = test.body + 1; index < test.end; index += 1) {
      const token = code[index];
      const branch = BRANCHES.has(token?.value ?? '') && token?.kind === 'identifier' && code[index - 1]?.value !== '.';
      const logic = OPERATORS.has(token?.value ?? '') && endsOperand({ previous: code[index - 1] });

      if (token !== undefined && (branch || logic)) {
        violations.push({ label: `\`${token.value}\` in test \`${test.name}\`; write one test per path`, offset: token.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
