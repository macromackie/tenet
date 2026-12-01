/** Find each `name: name` property of an object literal. */
import { runCheck } from './lib/index.mjs';
import { listObjectLiterals, splitElements } from './syntax.mjs';

const RESERVED = new Set(['false', 'function', 'new', 'null', 'super', 'this', 'true', 'typeof', 'void']);

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const violations = [];

  for (const { close, open } of listObjectLiterals({ source })) {
    for (const element of splitElements({ code, end: close, partners, start: open + 1 })) {
      const [key, colon, value] = code.slice(element.start, element.end);

      if (element.end - element.start === 3 && key?.kind === 'identifier' && colon?.value === ':' && value?.value === key.value && !RESERVED.has(key.value) && text.slice(value.end, code[element.end]?.start ?? text.length).trim() === '') {
        violations.push({ label: `write \`${key.value}\` alone instead of \`${key.value}: ${key.value}\``, offset: key.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
