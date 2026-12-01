/** Find each place where production code detects that it runs under test. */
import { runCheck } from './lib/index.mjs';
import { TEST_FILE } from './test-calls.mjs';

const RUNNER_VARIABLES = new Set(['JEST_WORKER_ID', 'VITEST', 'VITEST_MODE', 'VITEST_POOL_ID', 'VITEST_WORKER_ID']);
const RUNNER_GLOBALS = new Set(['jest', 'vi', 'vitest']);
const MODE_VARIABLES = new Set(['MODE', 'NODE_ENV']);
const EQUALITY = new Set(['!=', '!==', '==', '===']);
const NOT_PRODUCTION = /(?:^|\/)(?:__mocks__|__tests__|e2e|fixtures|test|tests)\/|\.config\.[cm]?[jt]s$/u;

/**
 * Tell whether the variable named at `index`, with the chain that reads it, is compared with `'test'`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, start: number }} input The tokens, the first token of the chain and the index after its last token.
 * @returns {boolean}
 */
function isComparedToTest({ code, end, start }) {
  const right = EQUALITY.has(code[end]?.value ?? '') && readQuoted({ token: code[end + 1] }) === 'test';
  const left = EQUALITY.has(code[start - 1]?.value ?? '') && readQuoted({ token: code[start - 2] }) === 'test';

  return right || left;
}

/**
 * The text of a string token without its quotes.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {string | undefined}
 */
function readQuoted({ token }) {
  return token?.kind === 'string' ? token.value.slice(1, -1) : undefined;
}

/**
 * The places in one production source that detect a test run.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];
  const report = ({ label, offset }) => violations.push({ label: `${label}; production code must not behave differently under test`, offset });

  for (const [index, token] of code.entries()) {
    const quoted = readQuoted({ token });
    const name = token.kind === 'identifier' ? token.value : quoted;
    const bracketed = quoted !== undefined && code[index - 1]?.value === '[' && code[index + 1]?.value === ']';
    let start = bracketed ? index - 1 : index;

    while (['.', '?.'].includes(code[start - 1]?.value ?? '') && code[start - 2]?.kind === 'identifier') {
      start -= 2;
    }

    if (name !== undefined && RUNNER_VARIABLES.has(name) && (token.kind === 'identifier' || bracketed || code[index + 1]?.value === 'in')) {
      report({ label: `\`${name}\` is a test runner variable`, offset: token.start });
    } else if (name !== undefined && MODE_VARIABLES.has(name) && (token.kind === 'identifier' || bracketed) && isComparedToTest({ code, end: bracketed ? index + 2 : index + 1, start })) {
      report({ label: `\`${name}\` is compared with \`'test'\``, offset: token.start });
    } else if (token.value === 'typeof' && token.kind === 'identifier' && RUNNER_GLOBALS.has(code[index + 1]?.value ?? '')) {
      report({ label: `\`typeof ${code[index + 1].value}\` asks whether a test runner is loaded`, offset: token.start });
    } else if (token.value === 'import' && code[index + 1]?.value === '.' && code[index + 2]?.value === 'meta' && code[index + 3]?.value === '.' && code[index + 4]?.value === 'vitest') {
      report({ label: '`import.meta.vitest` holds test code inside the module', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => TEST_FILE.test(file) || NOT_PRODUCTION.test(file) });
