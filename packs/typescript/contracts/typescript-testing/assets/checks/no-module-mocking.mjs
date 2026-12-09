/** Find each module monkey-patch call (`vi.mock`, `vi.doMock`, `jest.mock`, `jest.doMock`, `mock.module`) in tests. */
import { runCheck } from './lib/index.mjs';
import { TEST_FILE } from './test-calls.mjs';

const TEST_DIR = /(?:^|\/)tests?\//u;
const BANNED_CALLS = new Map([
  ['jest', new Set(['doMock', 'mock'])],
  ['mock', new Set(['module'])],
  ['vi', new Set(['doMock', 'mock'])],
]);

/**
 * The module monkey-patch calls in one test source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const methods = BANNED_CALLS.get(token.value);
    const dot = code[index + 1];
    const member = code[index + 2];
    const open = code[index + 3];

    if (
      methods !== undefined &&
      token.kind === 'identifier' &&
      code[index - 1]?.value !== '.' &&
      dot?.value === '.' &&
      member?.kind === 'identifier' &&
      methods.has(member.value) &&
      open?.value === '('
    ) {
      violations.push({
        label: `\`${token.value}.${member.value}\` monkey-patches a module by path; inject a fake implementation instead`,
        offset: token.start,
      });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !TEST_FILE.test(file) && !TEST_DIR.test(file) });
