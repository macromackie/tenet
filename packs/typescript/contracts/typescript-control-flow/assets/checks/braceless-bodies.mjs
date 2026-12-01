/** Find each `if`, `else` or loop whose body is not a block. */
import { runCheck } from './lib/index.mjs';

/**
 * The index of the token that starts the body of the statement at `index`, and its keyword.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {{ body: number, word: string } | undefined}
 */
function findBody({ index, source }) {
  const { code, partners } = source;
  const word = code[index]?.value ?? '';

  // A keyword after `.` is a member, and one before `:` is an object key, such as `{ do: 'drop' }`.
  if (code[index - 1]?.value === '.' || code[index - 1]?.value === '?.' || code[index + 1]?.value === ':') {
    return;
  }

  if (word === 'else' || word === 'do') {
    return { body: index + 1, word };
  }

  const open = word === 'for' && code[index + 1]?.value === 'await' ? index + 2 : index + 1;

  if ((word === 'if' || word === 'for' || word === 'while') && code[open]?.value === '(') {
    return { body: (partners.get(open) ?? open) + 1, word };
  }
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const found = token.kind === 'identifier' ? findBody({ index, source }) : undefined;
    const next = found === undefined ? undefined : code[found.body];
    const endsDo = found?.word === 'while' && next?.value === ';';
    const chain = found?.word === 'else' && (next?.value === 'if' || next?.value === ':' || next?.value === ',');

    if (found !== undefined && next !== undefined && next.value !== '{' && !endsDo && !chain) {
      violations.push({ label: `the body of \`${found.word}\` has no braces; wrap it in \`{ }\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
