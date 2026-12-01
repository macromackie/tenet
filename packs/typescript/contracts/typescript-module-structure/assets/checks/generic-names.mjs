/** Find each file named `helpers`, `common`, `misc` or `utils`, and each declaration named with one generic word. */
import { runCheck } from './lib/index.mjs';

const GENERIC_FILES = new Set(['common', 'helpers', 'misc', 'utils']);
const GENERIC_NAMES = new Set(['common', 'data', 'helper', 'helpers', 'item', 'manager', 'misc', 'object', 'stuff', 'thing', 'things', 'util', 'utils']);
const DECLARERS = new Set(['class', 'enum', 'function', 'interface', 'type']);
const VARIABLES = new Set(['const', 'let', 'var']);

/**
 * The generic names of one source: its file name, and the functions, classes, types and
 * module-level variables it declares.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const stem = (source.path.split('/').at(-1) ?? '').split('.')[0] ?? '';
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const violations = GENERIC_FILES.has(stem) ? [{ label: `the file name \`${stem}\` is generic; name what the file holds`, offset: 0 }] : [];
  let depth = 0;

  for (const [index, token] of tokens.entries()) {
    const next = tokens[index + 1];
    const member = tokens[index - 1]?.value === '.';
    const declares =
      !member &&
      next?.kind === 'identifier' &&
      ((DECLARERS.has(token.value) && (token.value !== 'type' || ['<', '='].includes(tokens[index + 2]?.value ?? ''))) || (VARIABLES.has(token.value) && depth === 0 && tokens[index - 1]?.value !== '('));

    if (declares && GENERIC_NAMES.has(next.value.toLowerCase())) {
      violations.push({ label: `\`${next.value}\` is one generic word; name what it is`, offset: next.start });
    }

    depth += token.value === '{' && token.kind === 'punctuator' ? 1 : 0;
    depth -= token.value === '}' && token.kind === 'punctuator' ? 1 : 0;
  }

  return violations;
}

await runCheck({ inspect });
