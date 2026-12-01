/** Find each `.catch()` call whose callback does nothing. */
import { runCheck } from './lib/index.mjs';

/** The expression bodies that do nothing: `undefined`, `null` and `void 0`. */
const EMPTY_BODIES = new Set(['null', 'undefined', 'void 0']);

/**
 * The index of the first token of the callback's body, and whether that body is a block, for
 * a callback that starts at `start`; or undefined when no function starts there.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {{ block: boolean, body: number } | undefined}
 */
function findBody({ code, partners, start }) {
  let cursor = code[start]?.value === 'async' ? start + 1 : start;

  if (code[cursor]?.value === 'function') {
    cursor += code[cursor + 1]?.kind === 'identifier' ? 2 : 1;
    const close = partners.get(cursor);

    return close === undefined ? undefined : { block: true, body: close + 1 };
  }

  if (code[cursor]?.value === '(') {
    cursor = partners.get(cursor) ?? cursor;
  }

  if (code[cursor + 1]?.value !== '=>') {
    return;
  }

  return { block: code[cursor + 2]?.value === '{', body: cursor + 2 };
}

/**
 * The empty rejection callbacks in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const call = token.value === 'catch' && code[index - 1]?.value === '.' && code[index + 1]?.value === '(';
    const close = partners.get(index + 1);
    const found = call ? findBody({ code, partners, start: index + 2 }) : undefined;

    if (found === undefined || close === undefined) {
      continue;
    }

    const emptyBlock = found.block && partners.get(found.body) === found.body + 1;
    const expression = code.slice(found.body, close).map((entry) => entry.value).join(' ');

    if (emptyBlock || (!found.block && EMPTY_BODIES.has(expression))) {
      violations.push({ label: 'this `.catch()` callback does nothing, so the rejection is lost; handle it or let it propagate', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
