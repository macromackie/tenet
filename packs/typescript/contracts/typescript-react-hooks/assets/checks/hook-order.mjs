/** Find each hook call out of order: state, ref and context hooks first, effect hooks last. */
import { runCheck } from './lib/index.mjs';
import { listHookOwners } from './hook-calls.mjs';

const FIRST = new Set(['useContext', 'useReducer', 'useRef', 'useState']);
const LAST = new Set(['useEffect', 'useInsertionEffect', 'useLayoutEffect']);

/**
 * The group of a hook: 0 for state, ref and context, 2 for effects, 1 for every other hook.
 * @param {{ name: string }} input
 * @returns {number}
 */
function readGroup({ name }) {
  if (FIRST.has(name)) {
    return 0;
  }

  return LAST.has(name) ? 2 : 1;
}

/**
 * The first hook call out of order in each component or hook of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const owner of listHookOwners({ source })) {
    let highest = 0;

    for (const index of owner.calls) {
      const token = source.code[index];
      const group = readGroup({ name: token?.value ?? '' });

      if (group < highest) {
        violations.push({ label: `\`${token?.value}\` comes after a hook of a later group; call state, ref and context hooks first and effects last`, offset: token?.start ?? 0 });
        break;
      }

      highest = group;
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
