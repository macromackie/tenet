/** The `let`, `const` and `var` declarations of a source, with the names each one binds. */
import { breaksStatement } from './lib/index.mjs';

/**
 * One declarator. `names` are indexes into `source.code` of the identifiers it binds. `init` is
 * the token range of its initializer, or undefined. `iterates` is true for the `x` of
 * `for (let x of xs)` and `for (let x in xs)`.
 * @typedef {{ readonly init: { readonly end: number, readonly start: number } | undefined, readonly iterates: boolean, readonly names: readonly number[], readonly start: number }} Declarator
 */

/**
 * One declaration. `keyword` is the index of `let`, `const` or `var`.
 * @typedef {{ readonly declarators: readonly Declarator[], readonly keyword: number }} Declaration
 */

const CLOSERS = new Set([')', ']', '}']);

/**
 * The index after the expression that starts at `start`: the first `,` or `;` outside brackets,
 * a closing bracket, or the line break that ends the statement.
 * @param {{ source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {number}
 */
export function findExpressionEnd({ source, start }) {
  const { code, partners, text } = source;
  let at = start;

  while (at < code.length) {
    const mate = partners.get(at);
    const opener = mate !== undefined && mate > at;

    if (!opener && (CLOSERS.has(code[at]?.value ?? '') || [',', ';'].includes(code[at]?.value ?? ''))) {
      return at;
    }

    at = opener ? mate + 1 : at + 1;

    if (breaksStatement({ next: code[at], previous: code[at - 1], text })) {
      return at;
    }
  }

  return at;
}

/**
 * The index of the first top-level `=` in `[start, end)`, or `end`.
 * @param {{ end: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {number}
 */
function findDefault({ end, source, start }) {
  let at = start;

  while (at < end) {
    const mate = source.partners.get(at);

    if (source.code[at]?.value === '=') {
      return at;
    }

    at = mate !== undefined && mate > at ? mate + 1 : at + 1;
  }

  return end;
}

/**
 * The identifiers a binding pattern in `[start, end)` declares.
 * @param {{ end: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {readonly number[]}
 */
export function readBindingNames({ end, source, start }) {
  const { code, partners } = source;
  const first = code[start];

  if (first?.kind === 'identifier' && end === start + 1) {
    return [start];
  }

  if (first?.value !== '{' && first?.value !== '[') {
    return [];
  }

  const names = [];
  const close = partners.get(start) ?? end;
  let at = start + 1;

  while (at < close) {
    let stop = at;

    while (stop < close && code[stop]?.value !== ',') {
      const mate = partners.get(stop);

      stop = mate !== undefined && mate > stop ? mate + 1 : stop + 1;
    }

    const item = code[at]?.value === '...' ? at + 1 : at;
    const patternEnd = findDefault({ end: stop, source, start: item });
    const isKeyed = first.value === '{' && code[item + 1]?.value === ':';

    if (stop > at) {
      names.push(...readBindingNames({ end: patternEnd, source, start: isKeyed ? item + 2 : item }));
    }

    at = stop + 1;
  }

  return names;
}

/**
 * Every declaration of one source with `let`, `const` or `var`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Declaration[]}
 */
export function listDeclarations({ source }) {
  const { code, partners } = source;
  const declarations = [];

  for (const [index, token] of code.entries()) {
    const next = code[index + 1];
    const isKeyword = ['const', 'let', 'var'].includes(token.value) && token.kind === 'identifier' && !['.', '?.'].includes(code[index - 1]?.value ?? '');
    const isBinding = next !== undefined && (next.kind === 'identifier' || next.value === '[' || next.value === '{');

    if (!isKeyword || !isBinding) {
      continue;
    }

    const declarators = [];
    let at = index + 1;

    while (at < code.length) {
      const mate = partners.get(at);
      const patternEnd = code[at]?.value === '[' || code[at]?.value === '{' ? (mate ?? at) + 1 : at + 1;
      const names = readBindingNames({ end: patternEnd, source, start: at });
      const after = code[patternEnd];
      const initEnd = after?.value === '=' ? findExpressionEnd({ source, start: patternEnd + 1 }) : patternEnd;

      declarators.push({ init: after?.value === '=' ? { end: initEnd, start: patternEnd + 1 } : undefined, iterates: after?.value === 'of' || after?.value === 'in', names, start: at });

      if (code[initEnd]?.value !== ',') {
        break;
      }

      at = initEnd + 1;
    }

    declarations.push({ declarators, keyword: index });
  }

  return declarations;
}
