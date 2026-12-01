/** Find sibling markup children written on a condition and on its negation. */
import { runCheck } from './lib/index.mjs';

const SKIPPED = /\.(?:ts|mts|cts)$/u;

/**
 * A container child `{ condition && <Element /> }`: where it opens and ends, and its condition without outer parentheses.
 * @typedef {{ readonly close: number, readonly condition: string, readonly open: number }} Child
 */

/**
 * Read the container whose `{` is at `open` as a conditional child, or undefined.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {Child | undefined}
 */
function readChild({ code, open, partners }) {
  const close = partners.get(open) ?? open;
  let last = -1;

  for (let at = open + 1; at < close; at = ['(', '[', '{'].includes(code[at]?.value ?? '') ? (partners.get(at) ?? at) + 1 : at + 1) {
    if (code[at]?.value === '&&') {
      last = at;
    }
  }

  if (last === -1 || code[last + 1]?.kind !== 'jsx') {
    return undefined;
  }

  return { close, condition: normalize({ tokens: code.slice(open + 1, last).map((token) => token.value) }), open };
}

/**
 * The condition text without outer parentheses.
 * @param {{ tokens: readonly string[] }} input
 * @returns {string}
 */
function normalize({ tokens }) {
  let words = tokens;

  while (words[0] === '(' && words.at(-1) === ')' && wrapsAll({ words })) {
    words = words.slice(1, -1);
  }

  return words.join(' ');
}

/**
 * Tell whether the first parenthesis of the words closes at the last word.
 * @param {{ words: readonly string[] }} input
 * @returns {boolean}
 */
function wrapsAll({ words }) {
  let depth = 0;

  for (const [index, word] of words.entries()) {
    depth += word === '(' ? 1 : word === ')' ? -1 : 0;

    if (depth === 0) {
      return index === words.length - 1;
    }
  }

  return false;
}

/**
 * Tell whether one condition is the other with a `!` in front.
 * @param {{ left: string, right: string }} input
 * @returns {boolean}
 */
function isNegation({ left, right }) {
  const negated = (word) => normalize({ tokens: word.split(' ') });

  return negated(left) === `! ${right}` || negated(right) === `! ${left}` || negated(left) === `! ( ${right} )` || negated(right) === `! ( ${left} )`;
}

/**
 * The adjacent children of one source whose conditions are a condition and its negation.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];
  const children = [];

  for (const [index, token] of code.entries()) {
    const before = code[index - 1];
    const container = token.value === '{' && before?.kind.startsWith('jsx') && before.value !== '=' && partners.has(index);
    const sibling = token.value === '{' && children.at(-1)?.close === index - 1;

    if (container || sibling) {
      const child = readChild({ code, open: index, partners });

      if (child !== undefined) {
        const previous = children.at(-1);

        if (previous !== undefined && (previous.close === index - 1 || code.slice(previous.close + 1, index).every((entry) => entry.kind === 'jsx-text')) && isNegation({ left: previous.condition, right: child.condition })) {
          violations.push({ label: 'two sibling children sit on a condition and its negation; choose the element in one place', offset: token.start });
        }

        children.push(child);
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => SKIPPED.test(file) });
