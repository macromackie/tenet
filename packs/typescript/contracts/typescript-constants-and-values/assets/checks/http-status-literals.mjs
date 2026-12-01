/** Find each HTTP status code written as a numeric literal where a status is set, sent or compared. */
import { runCheck } from './lib/index.mjs';
import { isTestFile, readChainAfter, readChainBefore, readNumber } from './value-tokens.mjs';

const STATUS_NAMES = new Set(['status', 'statusCode']);
const STATUS_CALLS = new Set(['sendStatus', 'status', 'writeHead']);
const SETTERS = new Set([':', '=']);
const EQUALITIES = new Set(['!=', '!==', '==', '===']);
const SET_FILE = /(?:^|\/)http-status\.[^/]+$/u;

/**
 * Whether a number token is a three-digit status code from 100 to 599.
 * @param {import('./lib/tokenize-source.mjs').Token} token
 * @returns {boolean}
 */
function isStatusCode(token) {
  const value = readNumber(token);

  return token.kind === 'number' && /^\d{3}$/u.test(token.value) && value >= 100 && value <= 599;
}

/**
 * The status literals in one source: `status: 404`, `status = 404`, `response.status === 404`,
 * `404 === response.status` and `.status(404)`, `.sendStatus(404)` or `.writeHead(404)`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (!isStatusCode(token)) {
      continue;
    }

    const previous = code[index - 1]?.value ?? '';
    const name = code[index - 2]?.value.replaceAll(/['"]/gu, '') ?? '';
    const isSet = SETTERS.has(previous) && STATUS_NAMES.has(name);
    const isComparedAfter = EQUALITIES.has(previous) && STATUS_NAMES.has(readChainBefore({ code, index: index - 1, partners })[0] ?? '');
    const isComparedBefore = EQUALITIES.has(code[index + 1]?.value ?? '') && STATUS_NAMES.has(readChainAfter({ code, index: index + 2, partners }).at(-1) ?? '');
    const isSent = previous === '(' && STATUS_CALLS.has(name) && code[index - 3]?.value === '.';

    if (isSet || isComparedAfter || isComparedBefore || isSent) {
      violations.push({ label: `\`${token.value}\` is a bare status code; name it through the declared status set`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isTestFile(file) || SET_FILE.test(file) });
