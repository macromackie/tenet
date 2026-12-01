/** Find the functions of a source in its JavaScript tokens: declarations, expressions, arrows and methods. */

import { breaksStatement } from './split-statements.mjs';

/**
 * One function. Indexes point into `source.code`. `body` is the first token of the body,
 * `bodyClose` the `}` that closes a block body, or -1 for an expression body, and `end` the
 * index after the last token of the body. `open` and `close` are the parentheses of the
 * parameter list, or both the parameter itself for `value => ...`. `name` is the token before
 * the parameter list when it is an identifier, and otherwise `open`.
 * @typedef {{ readonly body: number, readonly bodyClose: number, readonly close: number, readonly end: number, readonly name: number, readonly open: number, readonly parameters: number }} FoundFunction
 */

const NOT_FUNCTIONS = new Set(['catch', 'extends', 'for', 'if', 'switch', 'while', 'with']);

/**
 * Count the parameters between the parentheses at `open` and `close`.
 * @param {{ close: number, code: readonly import('./tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function countParameters({ close, code, open, partners }) {
  let count = 0;
  let pending = false;

  for (let index = open + 1; index < close; index += 1) {
    if (code[index]?.value === ',') {
      count += 1;
      pending = false;
    } else {
      pending = true;
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return count + (pending ? 1 : 0);
}

/**
 * The function whose parameter list opens at `open`, or undefined when that parenthesis opens
 * no parameter list.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {FoundFunction | undefined}
 */
function readFunction({ code, open, partners }) {
  const close = partners.get(open);
  const before = code[open - 1]?.value ?? '';
  const forAwait = before === 'await' && code[open - 2]?.value === 'for';

  if (close === undefined || NOT_FUNCTIONS.has(before) || forAwait) {
    return;
  }

  const arrow = code[close + 1]?.value === '=>';
  const body = arrow ? close + 2 : close + 1;

  if (!arrow && code[body]?.value !== '{') {
    return;
  }

  const bodyClose = code[body]?.value === '{' ? (partners.get(body) ?? -1) : -1;
  const name = code[open - 1]?.kind === 'identifier' ? open - 1 : open;
  const parameters = countParameters({ close, code, open, partners });

  return { body, bodyClose, close, end: bodyClose === -1 ? -1 : bodyClose + 1, name, open, parameters };
}

/**
 * The index after an expression body that starts at `body`: the first `,`, `;` or closing
 * bracket outside its own brackets, or the line break that ends the statement.
 * @param {{ body: number, code: readonly import('./tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, text: string }} input
 * @returns {number}
 */
function findExpressionEnd({ body, code, partners, text }) {
  let at = body;

  while (at < code.length) {
    const mate = partners.get(at);
    const opener = mate !== undefined && mate > at;

    if (!opener && [',', ';', ')', ']', '}'].includes(code[at]?.value ?? '')) {
      return at;
    }

    const last = opener ? mate : at;

    if (breaksStatement({ next: code[last + 1], previous: code[last], text })) {
      return last + 1;
    }

    at = last + 1;
  }

  return at;
}

/**
 * Every function of one source, in source order.
 * @param {{ source: import('./read-source.mjs').Source }} input
 * @returns {readonly FoundFunction[]}
 */
export function findFunctions({ source }) {
  const { code, partners } = source;
  const functions = [];

  for (const [index, token] of code.entries()) {
    const single = token.kind === 'identifier' && code[index + 1]?.value === '=>';

    if (single) {
      const body = index + 2;
      const bodyClose = code[body]?.value === '{' ? (partners.get(body) ?? -1) : -1;

      functions.push({ body, bodyClose, close: index, end: bodyClose === -1 ? -1 : bodyClose + 1, name: index, open: index, parameters: 1 });
    }

    const found = token.value === '(' ? readFunction({ code, open: index, partners }) : undefined;

    if (found !== undefined) {
      functions.push(found);
    }
  }

  return functions.map((found) => (found.end === -1 ? { ...found, end: findExpressionEnd({ body: found.body, code, partners, text: source.text }) } : found));
}

/**
 * The 1-based line of each offset of a text, found by binary search over its line starts.
 * @param {{ text: string }} input
 * @returns {(offset: number) => number}
 */
export function indexLines({ text }) {
  const starts = [0];

  for (let index = 0; index < text.length; index += 1) {
    if (text[index] === '\n') {
      starts.push(index + 1);
    }
  }

  return (offset) => {
    let low = 0;
    let high = starts.length - 1;

    while (low < high) {
      const middle = Math.ceil((low + high) / 2);

      if ((starts[middle] ?? 0) <= offset) {
        low = middle;
      } else {
        high = middle - 1;
      }
    }

    return low + 1;
  };
}
