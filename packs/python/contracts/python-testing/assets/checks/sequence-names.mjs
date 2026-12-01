/** Find each test function whose name carries a sequence marker or a leading number. */
import { isTestPath, runCheck } from './lib/index.mjs';
import { findTests } from './test-functions.mjs';

const SEQUENCE = /^test_?\d+(?:_|$)|(?:^|_)(?:part|phase|stage|step)_?\d+(?:_|$)/u;

/**
 * The numbered tests of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return findTests({ source })
    .map((definition) => source.code[definition.name])
    .filter((token) => token !== undefined && SEQUENCE.test(token.value))
    .map((token) => ({ label: `the name \`${token?.value}\` numbers a step; name the behavior the test checks`, offset: token?.start ?? 0 }));
}

await runCheck({ inspect, skip: (file) => !isTestPath({ file }) });
