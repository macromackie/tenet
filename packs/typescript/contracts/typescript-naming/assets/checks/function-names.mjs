/** Find each function declared with `function` whose name is not camelCase, outside `.tsx` components. */
import { JSX_KINDS, findFunctions, runCheck } from './lib/index.mjs';

const CAMEL_CASE = /^[a-z][A-Za-z0-9]*$/u;
const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/u;

/**
 * Tell whether the function declared at the `function` token `index` returns markup in a `.tsx`
 * file: its body holds a JSX token.
 * @param {{ index: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function isComponent({ index, source }) {
  const { code } = source;
  const found = findFunctions({ source }).find((entry) => entry.name === index + 1);

  if (!source.path.endsWith('.tsx') || found === undefined) {
    return false;
  }

  return code.slice(found.body, found.end).some((token) => JSX_KINDS.has(token.kind));
}

/**
 * The function names in one source that are not camelCase.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.value !== 'function' || token.kind !== 'identifier' || code[index - 1]?.value === '.') {
      continue;
    }

    const at = code[index + 1]?.value === '*' ? index + 2 : index + 1;
    const name = code[at];
    const component = name !== undefined && PASCAL_CASE.test(name.value) && isComponent({ index: at - 1, source });

    if (name?.kind === 'identifier' && !CAMEL_CASE.test(name.value) && !component) {
      violations.push({ label: `the function name \`${name.value}\` is not camelCase, such as \`readInvoice\``, offset: name.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
