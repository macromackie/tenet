/** Find each `cfg!(test)` in production code, including `cfg!(not(test))` and `cfg!(all(test, …))`. */
import { findItems, findTestSpans, isInSpans, readTestFiles, runCheck } from './lib/index.mjs';

/**
 * The `cfg!` calls of one production source that name `test`.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if ((await readTestFiles({ scope }))(source.path)) {
    return [];
  }

  const { code, partners } = source;
  const spans = findTestSpans({ items: findItems({ source }) });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const close = partners.get(index + 2);
    const call = token.value === 'cfg' && code[index + 1]?.value === '!' && close !== undefined && close > index;

    if (!call || isInSpans({ index, spans })) {
      continue;
    }

    const detects = code.slice(index + 3, close).some((inside, offset) => inside.kind === 'identifier' && inside.value === 'test' && code[index + 2 + offset]?.value !== '::' && code[index + 4 + offset]?.value !== '::');

    if (detects) {
      violations.push({ label: '`cfg!(test)` makes the code behave differently under test; pass the difference in as an argument', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
