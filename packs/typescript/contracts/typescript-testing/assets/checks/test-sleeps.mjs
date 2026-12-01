/** Find each test that waits for a fixed time with a sleep such as `setTimeout`, `sleep` or `waitForTimeout`. */
import { breaksStatement, runCheck } from './lib/index.mjs';
import { TEST_FILE } from './test-calls.mjs';

const SLEEPS = new Set(['delay', 'setTimeout', 'sleep', 'waitForTimeout']);
const CONFIGURERS = new Set(['jest', 'vi', 'vitest']);
const ASSERTING = new Set(['done', 'expect']);
const CLOSERS = new Set([')', ',', ';', ']', '}']);

/**
 * The indexes of the sleep calls between two tokens, each a name from the list followed by `(`
 * that is not a call on `jest` or `vi`, which configure timeouts.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, start: number }} input
 * @returns {readonly number[]}
 */
function listSleeps({ code, end, start }) {
  const found = [];

  for (let index = start; index < end; index += 1) {
    const token = code[index];
    const member = code[index - 1]?.value === '.';
    const configured = member && CONFIGURERS.has(code[index - 2]?.value ?? '');

    if (token?.kind === 'identifier' && SLEEPS.has(token.value) && code[index + 1]?.value === '(' && !configured) {
      found.push(index);
    }
  }

  return found;
}

/**
 * The sleeps of one test source that a test waits on.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const flagged = new Set();

  for (const [index, token] of code.entries()) {
    if (token.value === 'await' && token.kind === 'identifier') {
      let end = index + 1;

      while (end < code.length) {
        const mate = partners.get(end);
        const opener = mate !== undefined && mate > end;

        if (!opener && CLOSERS.has(code[end]?.value ?? '')) {
          break;
        }

        const last = opener ? mate : end;

        if (breaksStatement({ next: code[last + 1], previous: code[last], text })) {
          end = last + 1;
          break;
        }

        end = last + 1;
      }

      listSleeps({ code, end, start: index + 1 }).forEach((at) => flagged.add(at));
    }

    const timer = token.value === 'setTimeout' && token.kind === 'identifier' && code[index + 1]?.value === '(' && !CONFIGURERS.has(code[index - 2]?.value ?? '');
    const close = timer ? partners.get(index + 1) : undefined;

    if (close !== undefined && code.slice(index + 2, close).some((entry) => entry.kind === 'identifier' && ASSERTING.has(entry.value))) {
      flagged.add(index);
    }
  }

  return [...flagged].toSorted((left, right) => left - right).map((at) => ({ label: `\`${code[at].value}\` waits for a fixed time; wait for the event or use a fake clock`, offset: code[at].start }));
}

await runCheck({ inspect, skip: (file) => !TEST_FILE.test(file) });
