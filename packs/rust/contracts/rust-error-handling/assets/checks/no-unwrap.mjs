/** Find each `.unwrap()`, `.expect(…)` and `dbg!` in production code: outside tests, benches, examples and `#[cfg(test)]` code. */
import { findItems, findTestSpans, isInSpans, readTestFiles, runCheck } from './lib/index.mjs';

const PANICS = new Set(['expect', 'unwrap']);

/**
 * The panicking calls and debug macros of one production source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if ((await readTestFiles({ scope }))(source.path)) {
    return [];
  }

  const { code } = source;
  const spans = findTestSpans({ items: findItems({ source }) });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const call = PANICS.has(token.value) && code[index - 1]?.value === '.' && code[index + 1]?.value === '(';
    const debug = token.value === 'dbg' && code[index + 1]?.value === '!';

    if ((call || debug) && !isInSpans({ index, spans })) {
      violations.push({ label: call ? `\`.${token.value}()\` panics in production code; return the error` : '`dbg!` is a debugging leftover', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => file.split('/').includes('examples') });
