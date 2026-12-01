/** Find each `if` and `elif` chain that compares one expression with `==` against values `case` can match. */
import { runCheck, walkStatements } from './lib/index.mjs';
import { readTopLevel } from './read-conditions.mjs';

const CONSTANTS = new Set(['False', 'None', 'True']);

/**
 * Tell whether tokens form a value that a `case` pattern matches by equality: one literal, a
 * negative number, or a dotted name such as `Color.RED`.
 * @param {{ tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isMatchable({ tokens }) {
  const [first, second] = tokens;
  const single = tokens.length === 1 && (first?.kind === 'number' || (first?.kind === 'string' && !/[ft]/u.test(first.prefix ?? '')) || CONSTANTS.has(first?.value ?? ''));
  const negative = tokens.length === 2 && first?.value === '-' && second?.kind === 'number';
  const dotted = tokens.length >= 3 && tokens.every((token, index) => (index % 2 === 0 ? token.kind === 'name' : token.value === '.'));

  return single || negative || dotted;
}

/**
 * The compared expression of a condition `subject == value`, as text, or undefined.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: import('./lib/read-statements.mjs').Statement }} input
 * @returns {string | undefined}
 */
function readSubject({ source, statement }) {
  const { code } = source;
  const top = readTopLevel({ source, statement }).map((index) => code[index]);
  const equals = top.filter((token) => token?.value === '==');
  const split = code.findIndex((token, index) => index > statement.from && index < statement.to && token === equals[0]);
  const plain = top.every((token) => !['!=', '<', '<=', '>', '>=', 'and', 'in', 'is', 'not', 'or'].includes(token?.value ?? ''));

  if (equals.length !== 1 || !plain || !isMatchable({ tokens: code.slice(split + 1, statement.to) })) {
    return undefined;
  }

  return code.slice(statement.from + 1, split).map((token) => token.value).join(' ');
}

/**
 * The equality chains of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      const subject = statement.keyword === 'if' ? readSubject({ source, statement }) : undefined;
      const repeated = statement.branches.some((branch) => branch.keyword === 'elif' && readSubject({ source, statement: branch }) === subject);

      if (subject !== undefined && repeated) {
        violations.push({ label: `this chain compares \`${subject}\` with one value after another; write it as a \`match\` statement`, offset: source.code[statement.from]?.start ?? 0 });
      }
    },
  });

  return violations;
}

await runCheck({ inspect });
