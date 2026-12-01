/** Read the `if` statements of a source with the extent of each branch. */
import { splitStatements } from './lib/index.mjs';

/**
 * One branch body: `start` and `end` are indexes into `source.code`, `end` exclusive. A block body
 * has `block` true, and its statements lie between the braces.
 * @typedef {{ readonly block: boolean, readonly end: number, readonly start: number }} Body
 */

/**
 * One `if` statement. `condition` is the range inside its parentheses. `otherwise` is the body after
 * `else`, and `chained` tells that this body is itself an `if`.
 * @typedef {{ readonly body: Body, readonly chained: boolean, readonly condition: { readonly end: number, readonly start: number }, readonly elseAt: number, readonly index: number, readonly otherwise: Body | undefined }} IfStatement
 */

/**
 * The body that starts at `index`: a block, or one statement without braces.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Body}
 */
export function readBody({ index, source }) {
  const { code, partners, text } = source;

  if (code[index]?.value === '{') {
    return { block: true, end: (partners.get(index) ?? index) + 1, start: index };
  }

  const [statement] = splitStatements({ code, end: code.length, partners, start: index, text });

  return { block: false, end: statement?.end ?? index + 1, start: index };
}

/**
 * The statements of a block body, in order.
 * @param {{ body: Body, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/split-statements.mjs').Statement[]}
 */
export function listBlockStatements({ body, source }) {
  const { code, partners, text } = source;

  return splitStatements({ code, end: body.end - 1, partners, start: body.start + 1, text });
}

/**
 * Every `if` statement of the source, in source order.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly IfStatement[]}
 */
export function listIfs({ source }) {
  const { code, partners } = source;
  const found = [];

  for (const [index, token] of code.entries()) {
    const open = index + 1;

    if (token.value !== 'if' || code[index - 1]?.value === '.' || code[open]?.value !== '(') {
      continue;
    }

    const close = partners.get(open) ?? open;
    const body = readBody({ index: close + 1, source });
    const elseAt = code[body.end]?.value === 'else' ? body.end : -1;

    found.push({
      body,
      chained: elseAt !== -1 && code[elseAt + 1]?.value === 'if',
      condition: { end: close, start: open + 1 },
      elseAt,
      index,
      otherwise: elseAt === -1 ? undefined : readBody({ index: elseAt + 1, source }),
    });
  }

  return found;
}
