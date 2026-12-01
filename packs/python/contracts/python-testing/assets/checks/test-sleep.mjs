/** Find each sleep in test code. */
import { findImports, isTestPath, runCheck } from './lib/index.mjs';
import { readChains } from './read-chains.mjs';

const CLOCKS = new Set(['anyio', 'asyncio', 'gevent', 'time', 'trio']);

/**
 * The sleeps of one source, under any name they are imported as.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const bindings = findImports({ source }).filter((binding) => CLOCKS.has(binding.module));
  const modules = new Set(bindings.filter((binding) => binding.name === '').map((binding) => binding.bound));
  const sleeps = new Set(bindings.filter((binding) => binding.name === 'sleep').map((binding) => binding.bound));
  const violations = [];

  for (const { chain, first, open } of readChains({ source })) {
    const [head, tail, ...rest] = chain.split('.');
    const isSleep = rest.length === 0 && ((tail === 'sleep' && modules.has(head ?? '')) || (tail === undefined && sleeps.has(head ?? '')));

    if (open !== -1 && isSleep) {
      violations.push({ label: 'this test waits with a sleep; wait for the event itself or inject a clock', offset: source.code[first]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !isTestPath({ file }) });
