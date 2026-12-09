/** Find each test case or hook outside the one top-level `describe` suite of its file, and each second top-level suite. */
import { runCheck } from './lib/index.mjs';
import { TEST_FILE, listTestCalls } from './test-calls.mjs';

/**
 * The cases and hooks of one test source that sit outside its single top-level suite.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const calls = listTestCalls({ source });
  const suites = calls.filter((call) => call.kind === 'suite');
  const inside = (call, outer) => call.index > outer.open && call.index < outer.close;
  const top = suites.filter((suite) => !suites.some((outer) => outer !== suite && inside(suite, outer)));
  const violations = [];

  for (const suite of top.slice(1)) {
    violations.push({ label: 'this file already has a top-level suite; keep one `describe` per file', offset: code[suite.index].start });
  }

  for (const call of calls.filter((entry) => entry.kind === 'case' || entry.kind === 'hook')) {
    if (!suites.some((suite) => inside(call, suite))) {
      violations.push({ label: `this ${call.kind} is outside a \`describe\` suite; put it inside the file's one top-level suite`, offset: code[call.index].start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !TEST_FILE.test(file) });
