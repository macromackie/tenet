/** Tell which parentheses of a source open the arguments of a call, and which group an expression. */

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

const NOT_CALLEES = new Set([
  'await', 'case', 'catch', 'delete', 'do', 'else', 'for', 'function', 'if', 'import', 'in', 'instanceof',
  'of', 'return', 'switch', 'throw', 'typeof', 'void', 'while', 'with', 'yield',
]);

/**
 * Tell whether the `(` at `index` opens the arguments of a call or a `new` expression, and not a
 * group, a condition or a parameter list.
 * @param {{ code: readonly Token[], index: number, parameterLists: ReadonlySet<number> }} input
 * @returns {boolean}
 */
export function isCallParen({ code, index, parameterLists }) {
  const previous = code[index - 1];

  if (code[index]?.value !== '(' || previous === undefined || parameterLists.has(index)) {
    return false;
  }

  if (previous.kind === 'identifier') {
    return !NOT_CALLEES.has(previous.value);
  }

  return previous.value === ')' || previous.value === ']' || previous.value === '?.';
}

/**
 * The parentheses that open a parameter list: a function's, a method's or an arrow's.
 * @param {{ functions: readonly { close: number, open: number }[] }} input
 * @returns {ReadonlySet<number>}
 */
export function listParameterLists({ functions }) {
  return new Set(functions.filter((found) => found.open !== found.close).map((found) => found.open));
}
