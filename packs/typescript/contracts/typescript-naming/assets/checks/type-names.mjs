/** Find each class, interface or type alias whose name is not PascalCase. */
import { runCheck } from './lib/index.mjs';

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/u;
const HERITAGE = new Set(['extends', 'implements']);

/**
 * The index of the name that the token at `index` declares, or -1 when it declares none.
 * @param {{ index: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {number}
 */
function declaredName({ index, tokens }) {
  const token = tokens[index];
  const name = tokens[index + 1];
  const member = tokens[index - 1]?.value === '.';

  if (token?.kind !== 'identifier' || name?.kind !== 'identifier' || member || HERITAGE.has(name.value)) {
    return -1;
  }

  if (token.value === 'class' || token.value === 'interface') {
    return index + 1;
  }

  const alias = token.value === 'type' && ['<', '='].includes(tokens[index + 2]?.value ?? '');

  return alias ? index + 1 : -1;
}

/**
 * The type names in one source that are not PascalCase.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = [];

  for (const index of tokens.keys()) {
    const name = tokens[declaredName({ index, tokens })];

    if (name !== undefined && !PASCAL_CASE.test(name.value)) {
      violations.push({ label: `the type name \`${name.value}\` is not PascalCase, such as \`InvoiceTotal\``, offset: name.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
