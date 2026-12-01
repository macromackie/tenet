/** Find each test or suite name that starts with a sequence marker such as `(a)`, `3.` or `step 2:`. */
import { runCheck } from './lib/index.mjs';
import { TEST_FILE, listTestCalls, readText } from './test-calls.mjs';

const MARKER = /^\s*(?:\((?:[a-z]|\d{1,3})\)|(?:[a-z]|\d{1,3})\)|\d{1,3}[.:](?=\s|$)|[a-z]\.(?=\s)|(?:case|part|phase|scenario|stage|step)\s*\d+\s*(?:[:.)-]|$))/iu;

/**
 * The names in one test source that start with a sequence marker.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return listTestCalls({ source })
    .filter((call) => call.kind !== 'hook')
    .flatMap((call) => {
      const text = readText({ token: code[call.open + 1] });

      return text !== undefined && MARKER.test(text) ? [{ label: `\`${text}\` starts with a sequence marker; name the test for the guarantee it protects`, offset: code[call.open + 1].start }] : [];
    });
}

await runCheck({ inspect, skip: (file) => !TEST_FILE.test(file) });
