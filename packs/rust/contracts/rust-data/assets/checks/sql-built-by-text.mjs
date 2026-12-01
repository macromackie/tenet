/** Find each SQL statement that code builds with `format!`, `write!` or `push_str` instead of one whole literal. */
import { findItems, findTestSpans, isInSpans, readTestFiles, runCheck } from './lib/index.mjs';
import { isFragment, readLiteral } from './sql-text.mjs';

const MACROS = new Set(['format', 'write', 'writeln']);

/**
 * The first string literal between the brackets that open at `open`, if one comes before any nested call.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], close: number, open: number }} input
 * @returns {string | undefined}
 */
function readFirstLiteral({ code, close, open }) {
  const token = code.slice(open + 1, close).find((found) => found.kind === 'string');

  return token === undefined ? undefined : readLiteral({ token });
}

/**
 * The statements built from text in one source, outside test code.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const isTestFile = await readTestFiles({ scope });

  if (isTestFile(source.path)) {
    return [];
  }

  const { code, partners } = source;
  const spans = findTestSpans({ items: findItems({ source }) });
  const violations = [];

  code.forEach((token, index) => {
    const isMacro = token.kind === 'identifier' && MACROS.has(token.name) && code[index + 1]?.value === '!' && code[index + 2]?.value === '(';
    const isPush = token.name === 'push_str' && code[index - 1]?.value === '.' && code[index + 1]?.value === '(';
    const open = isMacro ? index + 2 : index + 1;
    const text = isMacro || isPush ? readFirstLiteral({ code, close: partners.get(open) ?? open, open }) : undefined;

    if (text !== undefined && isFragment({ text }) && !isInSpans({ index, spans })) {
      violations.push({ label: `SQL text is built with \`${isPush ? 'push_str' : `${token.name}!`}\`; write the statement as one literal and bind each value as a parameter`, offset: token.start });
    }
  });

  return violations;
}

await runCheck({ inspect });
