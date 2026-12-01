/** Find each HTTP status code written as a number where a name from `HTTPStatus` or `status` belongs. */
import { isTestPath, runCheck } from './lib/index.mjs';

const STATUS_NAMES = new Set(['status', 'status_code']);
const COMPARISONS = new Set(['!=', '<', '<=', '==', '>', '>=']);
const ANNOTATION = new Set(['.', '[', ']', '|']);
const MIN_STATUS = 100;
const MAX_STATUS = 599;

/**
 * Tell whether a token is an integer literal in the range of HTTP status codes.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function isStatusNumber({ token }) {
  const text = token?.value.replaceAll('_', '') ?? '';

  return token?.kind === 'number' && /^\d+$/u.test(text) && Number(text) >= MIN_STATUS && Number(text) <= MAX_STATUS;
}

/**
 * Tell whether the tokens before an `=` end in a status name, with or without an annotation.
 * @param {{ before: number, code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function endsInStatusName({ before, code }) {
  let index = before;

  while (index > 0 && code[index]?.value !== ':' && (code[index]?.kind === 'name' || ANNOTATION.has(code[index]?.value ?? ''))) {
    index -= 1;
  }

  const name = code[index]?.value === ':' ? code[index - 1] : code[before];

  return name?.kind === 'name' && STATUS_NAMES.has(name.value);
}

/**
 * Tell whether the tokens after a comparison operator are a dotted name that ends in a status name.
 * @param {{ after: number, code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function startsWithStatusName({ after, code }) {
  let index = after;

  while (code[index]?.kind === 'name' && code[index + 1]?.value === '.') {
    index += 2;
  }

  return code[index]?.kind === 'name' && STATUS_NAMES.has(code[index].value) && code[index + 1]?.kind !== 'name';
}

/**
 * The status numbers of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const before = code[index - 1];
    const after = code[index + 1];
    const assigned = before?.value === '=' && endsInStatusName({ before: index - 2, code });
    const compared = COMPARISONS.has(before?.value ?? '') && code[index - 2]?.kind === 'name' && STATUS_NAMES.has(code[index - 2]?.value ?? '');
    const reversed = COMPARISONS.has(after?.value ?? '') && startsWithStatusName({ after: index + 2, code });
    const raised = before?.value === '(' && /(?:HTTPException|^abort)$/u.test(code[index - 2]?.value ?? '') && [',', ')'].includes(after?.value ?? '');

    if (isStatusNumber({ token }) && (assigned || compared || reversed || raised)) {
      violations.push({ label: `\`${token.value}\` is an HTTP status code; write it as \`HTTPStatus\` or \`fastapi.status\` member`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
