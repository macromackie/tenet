/** Find each function declared with a name that is `handle` plus a capital. */
import { findFunctions, readFunctionName, runCheck } from './lib/index.mjs';

const HANDLE = /^handle[A-Z0-9]/u;

/**
 * The functions of one source named `handle` plus what they handle.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const found of findFunctions({ source })) {
    const name = readFunctionName({ code, found })?.token;

    if (name !== undefined && HANDLE.test(name.value)) {
      violations.push({ label: `rename \`${name.value}\` to \`on\` plus what it handles, such as \`on${name.value.slice('handle'.length)}\``, offset: name.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
