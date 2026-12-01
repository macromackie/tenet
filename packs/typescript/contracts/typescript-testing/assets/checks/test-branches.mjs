/** Find each branch in a test case body: `if`, `switch`, a conditional operator, `&&`, `||` or `??`. */
import { runCheck } from './lib/index.mjs';
import { TEST_FILE, listTestCalls } from './test-calls.mjs';

const BRANCH_WORDS = new Set(['if', 'switch']);
const BRANCH_OPERATORS = new Set(['&&', '&&=', '?', '??', '??=', '||', '||=']);

/**
 * The branches in the case bodies of one test source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const call of listTestCalls({ source }).filter((entry) => entry.kind === 'case' && entry.body !== undefined)) {
    for (let index = call.body.start; index < call.body.end; index += 1) {
      const token = code[index];
      const word = token?.kind === 'identifier' && BRANCH_WORDS.has(token.value) && code[index - 1]?.value !== '.' && code[index + 1]?.value !== ':';
      const operator = token?.kind === 'punctuator' && BRANCH_OPERATORS.has(token.value);

      if (word || operator) {
        violations.push({ label: `\`${token.value}\` branches inside a test case, so some runs skip what the name promises; split the case`, offset: token.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !TEST_FILE.test(file) });
