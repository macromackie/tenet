/** Find each test function whose name holds a sequence marker such as `step_2` or a leading number. */
import { findTestFunctions } from './test-functions.mjs';
import { runCheck } from './lib/index.mjs';

const STAGES = new Set(['phase', 'stage', 'step']);
const DIGITS = /^\d+$/u;
const PREFIXED = /^(?:t|test)\d+$/u;
const STAGED = /^(?:phase|stage|step)\d+$/u;
const LEADS = new Set(['t', 'test']);

/**
 * Tell whether a test name numbers its place in a sequence.
 * @param {{ name: string }} input
 * @returns {boolean}
 */
function hasSequenceMarker({ name }) {
  const words = name.replace(/^r#/u, '').split('_').filter((word) => word !== '');
  const [first = '', second = ''] = words;
  const leading = DIGITS.test(first) || PREFIXED.test(first) || (LEADS.has(first) && DIGITS.test(second));
  const stepped = words.some((word, index) => STAGED.test(word) || (STAGES.has(word) && DIGITS.test(words[index + 1] ?? '')));

  return leading || stepped;
}

/**
 * The test functions of one source whose name carries a sequence marker.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return findTestFunctions({ source })
    .filter((test) => hasSequenceMarker({ name: test.name }))
    .map((test) => ({ label: `\`${test.name}\` numbers its place in a sequence; name the guarantee the test protects`, offset: source.code[test.keyword + 1]?.start ?? 0 }));
}

await runCheck({ inspect });
