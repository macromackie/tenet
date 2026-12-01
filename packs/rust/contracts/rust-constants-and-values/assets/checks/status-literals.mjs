/** Find each HTTP status code written as a number in a call that takes one, outside test code. */
import { findItems, findTestSpans, isInSpans, isTestPath, readTestFiles, runCheck } from './lib/index.mjs';

const CALLEES = new Set(['set_status', 'status', 'status_code', 'with_status']);
const CONSTRUCTORS = new Set(['from_u16', 'try_from']);
const FIRST_CODE = 100;
const LAST_CODE = 599;

/**
 * The value of a plain integer token such as `404` or `404u16`, or -1 for any other token.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {number}
 */
function readInteger({ token }) {
  const match = token?.kind === 'number' ? /^(?<digits>\d[\d_]*)(?:u16|u32|i32|u64|usize)?$/u.exec(token.value) : null;

  return match?.groups === undefined ? -1 : Number(match.groups.digits?.replaceAll('_', ''));
}

/**
 * Tell whether the token is a number in the range of HTTP status codes.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function isStatusNumber({ token }) {
  const value = readInteger({ token });

  return value >= FIRST_CODE && value <= LAST_CODE;
}

/**
 * The tokens of each argument of the call whose `(` is at `open`, as `[first, last]` index pairs.
 * @param {{ open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly (readonly [number, number])[]}
 */
function listArguments({ open, source }) {
  const { code, partners } = source;
  const close = partners.get(open) ?? open;
  const found = [];
  let first = open + 1;

  for (let index = open + 1; index <= close; index += 1) {
    if (index === close || code[index]?.value === ',') {
      found.push(/** @type {const} */ ([first, index - 1]));
      first = index + 1;
    } else {
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return found;
}

/**
 * The status code literals of one source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if ((await readTestFiles({ scope }))(source.path)) {
    return [];
  }

  const { code } = source;
  const spans = findTestSpans({ items: findItems({ source }) });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const name = token.value;
    const typed = code[index - 2]?.value === 'StatusCode' && code[index - 1]?.value === '::';
    const called = code[index + 1]?.value === '(' && ((CONSTRUCTORS.has(name) && typed) || CALLEES.has(name));
    const literals = called ? listArguments({ open: index + 1, source }).filter(([first, last]) => first === last && isStatusNumber({ token: code[first] })) : [];
    const compared = name === 'as_u16' && code[index + 1]?.value === '(' && code[index + 2]?.value === ')' && ['==', '!='].includes(code[index + 3]?.value ?? '') && isStatusNumber({ token: code[index + 4] });
    const flagged = compared ? [index + 4] : literals.map(([first]) => first);

    for (const position of flagged.filter((found) => !isInSpans({ index: found, spans }))) {
      violations.push({ label: `the status code ${code[position]?.value} is a number; write the \`StatusCode\` constant`, offset: code[position]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
