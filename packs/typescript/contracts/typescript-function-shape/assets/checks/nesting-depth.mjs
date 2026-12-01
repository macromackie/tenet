/** Find each function in which control-flow blocks nest more than four deep. */
import { findFunctions, runCheck } from './lib/index.mjs';

const MAX_DEPTH = 4;
const HEADS = new Set(['catch', 'for', 'if', 'switch', 'while', 'with']);
const BARE_HEADS = new Set(['do', 'else', 'finally', 'try']);

/**
 * Tell whether the `{` at `index` opens the block of a control statement.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function opensControl({ code, index, partners }) {
  const before = code[index - 1]?.value ?? '';

  if (BARE_HEADS.has(before)) {
    return true;
  }

  const open = before === ')' ? partners.get(index - 1) : undefined;
  const head = open === undefined ? '' : (code[open - 1]?.value ?? '');

  return HEADS.has(head) || (head === 'await' && code[(open ?? 0) - 2]?.value === 'for');
}

/**
 * The first `{` between `from` and `to` that opens a control block deeper than the limit, not
 * counting nested functions, or -1.
 * @param {{ bodies: ReadonlySet<number>, depth: number, from: number, source: import('./lib/read-source.mjs').Source, to: number }} input
 * @returns {number}
 */
function findTooDeep({ bodies, depth, from, source, to }) {
  const { code, partners } = source;

  for (let index = from; index < to; index += 1) {
    const close = partners.get(index);

    if (code[index]?.value !== '{' || close === undefined || bodies.has(index)) {
      index = bodies.has(index) ? (close ?? index) : index;
      continue;
    }

    const inner = opensControl({ code, index, partners }) ? depth + 1 : depth;

    if (inner > MAX_DEPTH) {
      return index;
    }

    const found = findTooDeep({ bodies, depth: inner, from: index + 1, source, to: close });

    if (found !== -1) {
      return found;
    }

    index = close;
  }

  return -1;
}

/**
 * The functions with deeply nested control flow in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const functions = findFunctions({ source }).filter((found) => found.bodyClose !== -1);
  const bodies = new Set(functions.map((found) => found.body));
  const violations = [];

  for (const found of functions) {
    const deep = findTooDeep({ bodies, depth: 0, from: found.body + 1, source, to: found.bodyClose });

    if (deep !== -1) {
      violations.push({ label: `control flow nests more than ${MAX_DEPTH} blocks deep here; return early or name a step`, offset: source.code[deep]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
