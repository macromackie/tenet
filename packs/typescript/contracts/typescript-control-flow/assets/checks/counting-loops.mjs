/** Find each counting `for` loop whose counter only reads one array, as `items[i]`, in order. */
import { runCheck } from './lib/index.mjs';

/**
 * The header of a counting loop at the `for` token `index`: its counter and the array tokens, or
 * undefined when the header is not `let i = 0; i < array.length; i++`.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {{ array: readonly string[], close: number, counter: string } | undefined}
 */
function readHeader({ index, source }) {
  const { code, partners } = source;
  const open = index + 1;
  const close = partners.get(open);
  const header = code.slice(open + 1, close).map((token) => token.value);
  const [declare, counter = '', equals, zero, firstEnd, test, less] = header;
  const secondEnd = header.indexOf(';', 6);
  const bound = header.slice(7, secondEnd);
  const array = bound.slice(0, -2);
  const step = header.slice(secondEnd + 1).join(' ');
  const steps = [`${counter} ++`, `++ ${counter}`, `${counter} += 1`].includes(step);
  const plain = array.every((value, at) => (at % 2 === 0 ? /^[A-Za-z_$][\w$]*$/u.test(value) : value === '.' || value === '?.'));

  if (close === undefined || code[index - 1]?.value === '.' || secondEnd === -1 || array.length === 0 || !plain || !steps) {
    return;
  }

  const counts = declare === 'let' && equals === '=' && zero === '0' && firstEnd === ';' && test === counter && less === '<';

  return counts && bound.at(-2) === '.' && bound.at(-1) === 'length' ? { array, close, counter } : undefined;
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const header = token.value === 'for' && code[index + 1]?.value === '(' ? readHeader({ index, source }) : undefined;
    const open = header === undefined ? -1 : header.close + 1;
    const end = code[open]?.value === '{' ? (partners.get(open) ?? open) : open;

    if (header === undefined || code[open]?.value !== '{') {
      continue;
    }

    const array = header.array.join(' ');
    let uses = 0;
    let plain = true;

    for (let at = open + 1; at < end; at += 1) {
      const member = code[at - 1]?.value === '.' || code[at - 1]?.value === '?.';

      if (code[at]?.value === header.counter && code[at]?.kind === 'identifier' && !member) {
        const start = at - header.array.length - 1;
        const text = code.slice(start, at - 1).map((entry) => entry.value).join(' ');
        const read = text === array && code[at - 1]?.value === '[' && code[at + 1]?.value === ']';
        const after = code[at + 2]?.value ?? '';

        uses += 1;
        plain = plain && read && !/^(?:[-+*/%&|^]?=(?!=)|\+\+|--|\.\.\.)$/u.test(after) && code[start - 1]?.value !== '.';
      }
    }

    if (uses > 0 && plain) {
      violations.push({ label: `\`${header.counter}\` only reads \`${array.replaceAll(' ', '')}\` in order; write \`for (const item of ...)\``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
