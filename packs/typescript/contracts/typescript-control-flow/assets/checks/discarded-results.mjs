/** Find each statement that calls `map`, `filter`, `flatMap`, `some`, `every` or `find` and drops the result. */
import { breaksStatement, runCheck } from './lib/index.mjs';

const RESULT_METHODS = new Set(['every', 'filter', 'find', 'flatMap', 'map', 'some']);
const STARTS = new Set([';', '{', '}', 'else', 'do']);
const NOT_CHAIN = new Set(['await', 'return', 'yield', 'void', 'typeof', 'new', 'delete', 'throw', 'const', 'let', 'var', 'case', 'default', 'in', 'of', 'instanceof']);

/**
 * The index where the member chain that ends at `end` starts, or -1 when it holds something that
 * is not a plain chain of names, calls and index reads.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findChainStart({ code, end, partners }) {
  let at = end;

  for (;;) {
    const token = code[at - 1];
    const mate = partners.get(at - 1);

    if (token?.value === '.' || token?.value === '?.') {
      at -= 1;
    } else if (token !== undefined && (token.value === ')' || token.value === ']') && mate !== undefined) {
      at = mate;
    } else if (token !== undefined && (token.kind === 'identifier' || token.value === 'this') && !NOT_CHAIN.has(token.value)) {
      at -= 1;
    } else {
      return at;
    }
  }
}

/**
 * Whether a statement can start at `start`, judged by the token before it.
 * @param {{ source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {boolean}
 */
function startsStatement({ source, start }) {
  const { code, partners } = source;
  const before = code[start - 1];

  let container = before?.value === '}' ? partners.get(start - 1) : before?.value === '{' ? start - 1 : undefined;

  while (container !== undefined && code[container - 1]?.value === '}') {
    container = partners.get(container - 1);
  }

  if (container !== undefined && (code[container - 1]?.kind.startsWith('jsx') ?? false)) {
    return false;
  }

  if (before === undefined || STARTS.has(before.value)) {
    return true;
  }

  const open = before.value === ')' ? partners.get(start - 1) : undefined;

  return open !== undefined && ['for', 'if', 'while'].includes(code[open - 1]?.value ?? '');
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const call = RESULT_METHODS.has(token.value) && code[index - 1]?.value === '.' && code[index + 1]?.value === '(';
    const close = call ? partners.get(index + 1) : undefined;
    const next = close === undefined ? undefined : code[close + 1];
    const ends = close !== undefined && (next === undefined || next.value === ';' || next.value === '}' || breaksStatement({ next, previous: code[close], text: source.text }));
    const start = ends ? findChainStart({ code, end: index - 1, partners }) : -1;

    if (ends && start < index - 1 && startsStatement({ source, start })) {
      violations.push({ label: `the result of \`${token.value}\` is dropped; use a \`for...of\` loop to run effects`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
