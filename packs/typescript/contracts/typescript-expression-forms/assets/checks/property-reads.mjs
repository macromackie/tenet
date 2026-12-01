/** Find each `const name = value.name` that reads a property into a variable of the same name. */
import { breaksStatement, runCheck } from './lib/index.mjs';

const NOT_A_VALUE = new Set(['async', 'await', 'class', 'delete', 'function', 'import', 'in', 'instanceof', 'new', 'of', 'super', 'typeof', 'void', 'yield']);
const ENDS = new Set([';', ',', ')', ']', '}']);
const IDENTIFIER_NAME = /^[$_\p{ID_Start}][$‌‍\p{ID_Continue}]*$/u;

/**
 * Read the member chain that starts at `from`: a name, then `.name`, calls and `[...]` hops.
 * Returns where the chain ends, the name of its last `.name` or `['name']` hop and whether an
 * optional hop makes destructuring impossible, or undefined when no chain starts there.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, partners: ReadonlyMap<number, number> }} input
 * @returns {{ end: number, last: string | undefined, optional: boolean } | undefined}
 */
function readChain({ code, from, partners }) {
  const head = code[from];

  if (head?.kind !== 'identifier' || NOT_A_VALUE.has(head.value)) {
    return;
  }

  let at = from + 1;
  let last;
  let optional = false;

  for (;;) {
    const token = code[at];
    const name = code[at + 1];

    if (token?.value === '?.') {
      optional = true;
      at = name?.value === '(' || name?.value === '[' ? at + 1 : at + 2;
    } else if (token?.value === '.' && name?.kind === 'identifier') {
      last = name.value;
      at += 2;
    } else if ((token?.value === '(' || token?.value === '[') && partners.has(at)) {
      const quoted = token.value === '[' && name?.kind === 'string' && partners.get(at) === at + 2;

      last = quoted && IDENTIFIER_NAME.test(name.value.slice(1, -1)) ? name.value.slice(1, -1) : undefined;
      at = (partners.get(at) ?? at) + 1;
    } else {
      return { end: at, last, optional };
    }
  }
}

/**
 * Tell whether only white space lies between two offsets, so type stripping erased nothing there.
 * @param {{ end: number, start: number, text: string }} input
 * @returns {boolean}
 */
function isBlank({ end, start, text }) {
  return text.slice(start, end).trim() === '';
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const declared = ['const', 'let', 'var'].includes(token.value) && token.kind === 'identifier';
    const name = code[index + 1];

    if (!declared || name?.kind !== 'identifier' || code[index + 2]?.value !== '=') {
      continue;
    }

    const chain = readChain({ code, from: index + 3, partners });
    const after = chain === undefined ? undefined : code[chain.end];
    const ended = chain !== undefined && (after === undefined || ENDS.has(after.value) || breaksStatement({ next: after, previous: code[chain.end - 1], text }));
    const bare = chain !== undefined && isBlank({ end: after?.start ?? text.length, start: code[chain.end - 1]?.end ?? 0, text }) && isBlank({ end: code[index + 2]?.start ?? 0, start: name.end, text });

    if (ended && bare && !chain.optional && chain.last === name.value && chain.end > index + 4) {
      violations.push({ label: `destructure instead: \`${token.value} { ${name.value} } = ...\``, offset: name.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
