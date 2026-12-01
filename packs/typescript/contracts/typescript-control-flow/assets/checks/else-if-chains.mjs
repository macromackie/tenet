/** Find each `else if` chain that tests one value for equality in two neighboring branches. */
import { listIfs } from './if-statements.mjs';
import { runCheck } from './lib/index.mjs';

const EQUALITY = new Set(['==', '===']);
const BOUNDARIES = new Set(['&&', '||', '??', '?', ':', ',', '=', '=>', '!==', '!=', '<', '>', '<=', '>=']);
const LITERAL_KINDS = new Set(['number', 'string']);
const LITERAL_WORDS = new Set(['false', 'null', 'true', 'undefined']);
const CONSTANT = /^[A-Z][A-Za-z0-9_]*$/u;

/**
 * Whether the tokens are one literal or one constant such as `Kind.Circle` or `MAX`.
 * @param {readonly import('./lib/tokenize-source.mjs').Token[]} tokens
 * @returns {boolean}
 */
function isFixedValue(tokens) {
  const [first] = tokens;
  const plain = tokens.length === 1 && first !== undefined;

  if (plain && (LITERAL_KINDS.has(first.kind) || LITERAL_WORDS.has(first.value) || (first.kind === 'template' && !first.value.endsWith('${')))) {
    return true;
  }

  return tokens.length >= 1 && tokens.every((token, at) => (at % 2 === 0 ? token.kind === 'identifier' : token.value === '.')) && CONSTANT.test(first?.value ?? '');
}

/**
 * The text of the value that one condition compares with a fixed value by equality, or undefined
 * when the condition is anything else.
 * @param {{ source: import('./lib/read-source.mjs').Source, condition: { end: number, start: number } }} input
 * @returns {string | undefined}
 */
function readSubject({ condition, source }) {
  const { code, partners } = source;
  let at = condition.start;
  let operator = -1;

  while (at < condition.end) {
    const mate = partners.get(at);

    if (mate !== undefined && mate > at) {
      at = mate + 1;
      continue;
    }

    const value = code[at]?.value ?? '';

    if (BOUNDARIES.has(value)) {
      return;
    }

    if (EQUALITY.has(value)) {
      if (operator !== -1) {
        return;
      }

      operator = at;
    }

    at += 1;
  }

  if (operator === -1) {
    return;
  }

  const left = code.slice(condition.start, operator);
  const right = code.slice(operator + 1, condition.end);

  if (left.length === 0 || right.length === 0) {
    return;
  }

  const [fixed, subject] = isFixedValue(right) ? ['right', left] : isFixedValue(left) ? ['left', right] : [undefined, undefined];

  return fixed === undefined ? undefined : subject?.map((token) => token.value).join(' ');
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const ifs = new Map(listIfs({ source }).map((statement) => [statement.index, statement]));
  const violations = [];

  for (const statement of ifs.values()) {
    const next = statement.chained ? ifs.get(statement.elseAt + 1) : undefined;
    const subject = readSubject({ condition: statement.condition, source });

    if (next !== undefined && subject !== undefined && subject === readSubject({ condition: next.condition, source })) {
      violations.push({ label: `\`else if\` tests \`${subject}\` for equality again; write the chain as a \`switch\``, offset: code[next.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
