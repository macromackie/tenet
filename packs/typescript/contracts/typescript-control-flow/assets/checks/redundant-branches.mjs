/** Find each loop body that ends with `continue` and each `else` block that holds only an `if`. */
import { listBlockStatements, listIfs, readBody } from './if-statements.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The body of the loop that starts at `index`, or undefined when the token starts no loop.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {import('./if-statements.mjs').Body | undefined}
 */
function readLoopBody({ index, source }) {
  const { code, partners } = source;
  const word = code[index]?.value ?? '';
  const open = word === 'for' && code[index + 1]?.value === 'await' ? index + 2 : index + 1;

  if (code[index - 1]?.value === '.' || code[index - 1]?.value === '?.') {
    return;
  }

  if (word === 'do') {
    return readBody({ index: index + 1, source });
  }

  if ((word === 'for' || word === 'while') && code[open]?.value === '(') {
    const body = readBody({ index: (partners.get(open) ?? open) + 1, source });

    return code[body.start]?.value === ';' ? undefined : body;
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
    const body = token.kind === 'identifier' ? readLoopBody({ index, source }) : undefined;
    const last = body?.block === true ? listBlockStatements({ body, source }).at(-1) : undefined;
    const bare = last !== undefined && code[last.start]?.value === 'continue' && (code[last.start + 1]?.value === ';' || last.end === last.start + 1);

    if (bare) {
      violations.push({ label: 'the loop body ends with `continue`, which does nothing there; remove it', offset: code[last.start]?.start ?? 0 });
    }
  }

  for (const statement of listIfs({ source })) {
    const { otherwise } = statement;
    const inner = otherwise?.block === true ? listBlockStatements({ body: otherwise, source }) : [];

    if (inner.length === 1 && code[inner[0]?.start ?? 0]?.value === 'if') {
      violations.push({ label: 'an `else` block holds only an `if`; write `else if`', offset: code[statement.elseAt]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
