/** Find each declared name of one character, and each `_` whose value is read. */
import { listDeclaredNames, runCheck } from './lib/index.mjs';

/**
 * The one-character names in one source, and the `_` bindings that code reads.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const declared = listDeclaredNames({ source });
  const offsets = new Set(declared.map((entry) => entry.offset));
  const readsUnderscore = source.code.some((token, index) => token.value === '_' && !offsets.has(token.start) && source.code[index - 1]?.value !== '.');
  const violations = [];

  for (const entry of declared) {
    if (entry.name.length === 1 && (entry.name !== '_' || readsUnderscore)) {
      const label = entry.name === '_' ? '`_` marks an unread value, but this one is read; name it' : `\`${entry.name}\` is one character; name what it holds`;

      violations.push({ label, offset: entry.offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
