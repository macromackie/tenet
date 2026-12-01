/** Find each function whose cyclomatic complexity is above 10 or whose blocks nest more than four deep. */
import { findBody } from './blocks.mjs';
import { findItems, runCheck } from './lib/index.mjs';

const MAX_COMPLEXITY = 10;
const MAX_DEPTH = 4;
const NESTED_ITEMS = new Set(['fn', 'impl', 'mod', 'trait']);
const PLAIN_BLOCK_AFTER = new Set(['(', ',', ';', '=', '=>', '[', 'return', '{', '}']);

/**
 * Tell whether a token can end an operand, so that `&&` and `||` after it are boolean operators.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function endsOperand({ token }) {
  return token !== undefined && (['char', 'identifier', 'number', 'string'].includes(token.kind) || [')', ']', '?', '}'].includes(token.value));
}

/**
 * The cyclomatic complexity and the block depth of the tokens of one body, and where the depth
 * first passes the limit. Complexity is 1 plus each `if`, `while`, `loop`, `for` loop, `&&`, `||`
 * and each `match` arm after the first.
 * @param {{ from: number, skipped: readonly (readonly [number, number])[], source: import('./lib/read-source.mjs').Source, to: number }} input
 * @returns {{ complexity: number, depth: number, deep: number }}
 */
function measure({ from, skipped, source, to }) {
  const { code, partners } = source;
  const bodies = new Set();
  const stack = [];
  let complexity = 1;
  let depth = 0;
  let deep = -1;

  for (let index = from; index < to; index += 1) {
    const found = skipped.find(([first, last]) => index >= first && index <= last);

    if (found !== undefined) {
      index = found[1];
      continue;
    }

    const token = code[index];
    const value = token?.value ?? '';
    const body = ['for', 'if', 'match', 'while'].includes(value) ? findBody({ code, from: index + 1, partners }) : -1;
    const loops = value === 'for' && code.slice(index + 1, body).some((found) => found.value === 'in');

    if (value === 'if' || value === 'while' || value === 'loop' || loops) {
      complexity += 1;
    }

    if (['&&', '||'].includes(value) && endsOperand({ token: code[index - 1] })) {
      complexity += 1;
    }

    if (value === 'match' && body !== -1) {
      complexity += Math.max(0, countArms({ body, source }) - 1);
    }

    if (body !== -1 && (value !== 'for' || loops)) {
      bodies.add(body);
    } else if (['async', 'const', 'else', 'loop', 'move', 'unsafe'].includes(value) && code[index + 1]?.value === '{') {
      bodies.add(index + 1);
    }

    if (value === '{') {
      const block = bodies.has(index) || code[index - 1]?.value === '|' || PLAIN_BLOCK_AFTER.has(code[index - 1]?.value ?? '');

      stack.push(block);
      depth = Math.max(depth, stack.filter(Boolean).length);
      deep = deep === -1 && depth > MAX_DEPTH ? token.start : deep;
    } else if (value === '}') {
      stack.pop();
    }
  }

  return { complexity, deep, depth };
}

/**
 * The number of arms of the `match` whose body opens at `body`.
 * @param {{ body: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {number}
 */
function countArms({ body, source }) {
  const { code, partners } = source;
  const close = partners.get(body) ?? body;
  let arms = 0;

  for (let index = body + 1; index < close; index += 1) {
    arms += code[index]?.value === '=>' ? 1 : 0;
    index = Math.max(index, partners.get(index) ?? index);
  }

  return arms;
}

/**
 * The functions of one source that are too complex or too deep.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const items = findItems({ source });
  const violations = [];

  for (const [position, item] of items.entries()) {
    if (item.kind !== 'fn' || item.body === -1) {
      continue;
    }

    const skipped = items.filter((found) => found.parent === position && NESTED_ITEMS.has(found.kind)).map((found) => /** @type {const} */ ([found.first, found.end]));
    const { complexity, deep } = measure({ from: item.body + 1, skipped, source, to: item.end });
    const offset = source.code[item.keyword + 1]?.start ?? 0;

    if (complexity > MAX_COMPLEXITY) {
      violations.push({ label: `\`${item.name}\` has a cyclomatic complexity of ${complexity}; at most ${MAX_COMPLEXITY}`, offset });
    }

    if (deep !== -1) {
      violations.push({ label: `\`${item.name}\` nests blocks more than ${MAX_DEPTH} deep`, offset: deep });
    }
  }

  return violations;
}

await runCheck({ inspect });
