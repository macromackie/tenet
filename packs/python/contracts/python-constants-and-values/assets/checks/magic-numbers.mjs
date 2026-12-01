/**
 * Find each number other than -1, 0 and 1 outside a named constant, a keyword default or argument, a dict entry with a
 * written key, and a subscript.
 */
import { findDefinitions, isTestPath, runCheck, walkStatements } from './lib/index.mjs';
import { readAssignment } from './read-assignment.mjs';

const KEYWORDS = new Set(['and', 'assert', 'await', 'case', 'del', 'elif', 'else', 'for', 'from', 'if', 'import', 'in', 'is', 'lambda', 'match', 'not', 'or', 'raise', 'return', 'while', 'with', 'yield']);

/**
 * The numeric value of a number token, or NaN for a complex number.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {number}
 */
function readValue({ token }) {
  return /[jJ]$/u.test(token.value) ? Number.NaN : Number(token.value.replaceAll('_', ''));
}

/**
 * For each token, the index of the innermost bracket that holds it, or -1.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {readonly number[]}
 */
function readEnclosing({ code }) {
  const stack = [];
  const enclosing = [];

  for (const [index, token] of code.entries()) {
    if (token.kind === 'operator' && [')', ']', '}'].includes(token.value)) {
      stack.pop();
    }

    enclosing.push(stack.at(-1) ?? -1);

    if (token.kind === 'operator' && ['(', '[', '{'].includes(token.value)) {
      stack.push(index);
    }
  }

  return enclosing;
}

/**
 * Tell whether the bracket at `open` is a subscript: it follows a value and not an operator or keyword.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], open: number }} input
 * @returns {boolean}
 */
function isSubscript({ code, open }) {
  const before = code[open - 1];

  return code[open]?.value === '[' && ((before?.kind === 'name' && !KEYWORDS.has(before.value)) || before?.kind === 'string' || [')', ']', '}'].includes(before?.value ?? ''));
}

/**
 * The numbers of one source that no allowed place holds.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const enclosing = readEnclosing({ code });
  const parameters = new Set(findDefinitions({ source }).filter((definition) => definition.kind === 'def').map((definition) => definition.open));
  const named = new Set();
  const violations = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      const assignment = readAssignment({ source, statement });
      const bare = assignment?.name.value.replace(/^_+/u, '') ?? '';

      if (assignment !== undefined && bare !== '' && bare === bare.toUpperCase()) {
        for (const index of assignment.numbers) {
          named.add(index);
        }
      }
    },
  });

  for (const [index, token] of code.entries()) {
    const value = readValue({ token });
    const open = enclosing[index] ?? -1;
    const sign = code[index - 1]?.value === '-' ? index - 2 : index - 1;
    const isWhole = [',', ')', '}'].includes(code[index + 1]?.value ?? '');
    const isDefault = parameters.has(open) && code[sign]?.value === '=' && isWhole;
    const isKeyword = code[open]?.value === '(' && code[sign]?.value === '=' && code[sign - 1]?.kind === 'name' && isWhole;
    const isEntry = code[open]?.value === '{' && code[sign]?.value === ':' && code[sign - 1]?.kind === 'string' && isWhole;
    const allowed = value === 0 || value === 1 || named.has(index) || isDefault || isKeyword || isEntry || (open >= 0 && isSubscript({ code, open }));

    if (token.kind === 'number' && !allowed) {
      violations.push({ label: `\`${token.value}\` is a bare number; name it as a constant`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
