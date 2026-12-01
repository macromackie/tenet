/** Find each state setter that an effect calls synchronously, before any `await` and outside a listener. */
import { findFunctions, runCheck } from './lib/index.mjs';

const EFFECTS = new Set(['useEffect', 'useLayoutEffect']);
const SETTER = /^set[A-Z]/u;
const TIMERS = new Set(['setImmediate', 'setInterval', 'setTimeout']);
/** A call after one of these is a method of some object, such as `chart.setData(` or `chart?.setData(`, not a state setter. */
const MEMBER_ACCESS = new Set(['.', '?.']);

/**
 * The setter calls at the own level of each effect callback in one source, before its first `await`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const functions = findFunctions({ source });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const callback = EFFECTS.has(token.value) && code[index + 1]?.value === '(' ? functions.find((found) => found.open === index + 2 || (found.open === index + 3 && code[index + 2]?.value === 'async')) : undefined;

    if (callback === undefined) {
      continue;
    }

    const nested = functions.filter((other) => other !== callback && other.open > callback.body && other.end <= callback.end);

    for (let at = callback.body; at < callback.end; at += 1) {
      const inner = nested.find((other) => other.open === at);
      const call = code[at];

      if (inner !== undefined) {
        at = inner.end - 1;
      } else if (call?.value === 'await') {
        break;
      } else if (call?.kind === 'identifier' && SETTER.test(call.value) && !TIMERS.has(call.value) && code[at + 1]?.value === '(' && !MEMBER_ACCESS.has(code[at - 1]?.value ?? '')) {
        violations.push({ label: `the effect calls \`${call.value}\` as soon as it runs; compute the value during render or set it in a listener`, offset: call.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
