/** Find each regular expression without the `v` flag, literal or built with `RegExp`. */
import { runCheck } from './lib/index.mjs';
import { splitElements } from './syntax.mjs';

/**
 * The finding offsets of `RegExp(` calls whose flags are missing or are a string without `v`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.kind === 'regex' && !token.value.slice(token.value.lastIndexOf('/') + 1).includes('v')) {
      violations.push({ label: 'this regular expression lacks the `v` flag; add it', offset: token.start });
    }

    const open = index + 1;
    const close = partners.get(open);
    const isCall = token.value === 'RegExp' && token.kind === 'identifier' && code[open]?.value === '(' && close !== undefined && code[index - 1]?.value !== '.';

    if (isCall) {
      const flags = splitElements({ code, end: close, partners, start: open + 1 })[1];
      const text = flags !== undefined && flags.end - flags.start === 1 && code[flags.start]?.kind === 'string' ? code[flags.start]?.value : undefined;

      if (flags === undefined || (text !== undefined && !text.includes('v'))) {
        violations.push({ label: 'this `RegExp` lacks the `v` flag; pass it in the flags', offset: token.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
