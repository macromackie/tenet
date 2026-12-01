/** Find the tokens and statements that belong to one function and not to a function inside it. */

/** @typedef {import('./lib/read-statements.mjs').Statement} Statement */

/**
 * The body of a function without its docstring: a first statement made only of strings.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], statement: Statement }} input
 * @returns {readonly Statement[]}
 */
export function readBody({ code, statement }) {
  const [first, ...rest] = statement.body;
  const isDocstring = first !== undefined && !first.compound && code.slice(first.from, first.to).every((token) => token.kind === 'string');

  return isDocstring ? rest : statement.body;
}

/**
 * The line numbers that a `def` or `class` inside the body covers, decorators excluded.
 * @param {{ body: readonly Statement[] }} input
 * @returns {ReadonlySet<number>}
 */
export function readNestedLines({ body }) {
  const lines = new Set();
  const pending = [...body];

  while (pending.length > 0) {
    const statement = pending.pop();

    if (statement?.keyword === 'def' || statement?.keyword === 'class') {
      for (let line = statement.line; line <= statement.endLine; line += 1) {
        lines.add(line);
      }
    } else if (statement !== undefined) {
      pending.push(...statement.body, ...statement.branches);
    }
  }

  return lines;
}
