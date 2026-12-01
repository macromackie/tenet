/** Find each key of an object literal that sorts before the key above it, within a run between spreads. */
import { runCheck } from './lib/index.mjs';
import { listObjectLiterals, splitElements } from './syntax.mjs';

const MODIFIERS = new Set(['async', 'get', 'set']);

/**
 * The name an element declares, or undefined when it spreads, computes its key or has an escaped key.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], element: { end: number, start: number } }} input
 * @returns {{ name: string, offset: number } | undefined}
 */
function readKey({ code, element }) {
  let at = element.start;

  while ((MODIFIERS.has(code[at]?.value ?? '') || code[at]?.value === '*') && at + 1 < element.end && ![':', '(', ','].includes(code[at + 1]?.value ?? '')) {
    at += 1;
  }

  const token = code[at];

  if (token === undefined || !['identifier', 'number', 'string'].includes(token.kind) || token.value.includes('\\')) {
    return;
  }

  return { name: token.kind === 'string' ? token.value.slice(1, -1) : token.value, offset: token.start };
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const { close, open } of listObjectLiterals({ source })) {
    let previous;

    for (const element of splitElements({ code, end: close, partners, start: open + 1 })) {
      const key = readKey({ code, element });

      if (key !== undefined && previous !== undefined && previous > key.name) {
        violations.push({ label: `key \`${key.name}\` belongs above \`${previous}\`; write keys in ascending order`, offset: key.offset });
      }

      previous = key?.name;
    }
  }

  return violations;
}

await runCheck({ inspect });
