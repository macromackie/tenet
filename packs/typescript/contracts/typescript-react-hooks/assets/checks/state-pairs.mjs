/** Find each `useState` call not destructured into a value and a setter named `set` plus the value's name. */
import { runCheck } from './lib/index.mjs';
import { isHookCall } from './hook-calls.mjs';

/**
 * The `useState` calls in one source whose binding is not `[value, setValue]`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.value !== 'useState' || !isHookCall({ code, index })) {
      continue;
    }

    const start = code[index - 1]?.value === '.' ? index - 2 : index;
    const [open, value, comma, setter, close, assign] = code.slice(start - 6, start);
    const name = value?.value ?? '';
    const expected = `set${name.charAt(0).toUpperCase()}${name.slice(1)}`;
    const isPair = open?.value === '[' && comma?.value === ',' && close?.value === ']' && assign?.value === '=' && value?.kind === 'identifier';

    if (!isPair || setter?.value !== expected) {
      violations.push({ label: `destructure this state as \`[value, setValue]\`${isPair ? `, with the setter named \`${expected}\`` : ''}`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
