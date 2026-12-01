/** Find each type parameter that only a function's return type uses. */
import { findFunctions, listDeclaredNames, runCheck } from './lib/index.mjs';

/**
 * Tell whether `name` appears as a whole word in `text`.
 * @param {{ name: string, text: string }} input
 * @returns {boolean}
 */
function mentions({ name, text }) {
  return new RegExp(`(?<![$\\w])${name}(?![$\\w])`, 'u').test(text);
}

/**
 * The type parameters in one source that only the return type of their function uses.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, text } = source;
  const parameters = listDeclaredNames({ source }).filter((entry) => entry.kind === 'type-parameter');
  const violations = [];

  for (const found of findFunctions({ source })) {
    const listStart = code[found.open - 1]?.end ?? 0;
    const listEnd = code[found.open]?.start ?? 0;
    const own = parameters.filter((entry) => entry.offset >= listStart && entry.offset < listEnd);
    const inputs = text.slice(listEnd, code[found.close]?.end);
    const output = text.slice(code[found.close]?.end, code[found.body]?.start);

    for (const entry of own) {
      const list = `${text.slice(listStart, entry.offset)} ${text.slice(entry.offset + entry.name.length, listEnd)}`;
      const fixed = mentions({ name: entry.name, text: inputs }) || mentions({ name: entry.name, text: list });

      if (!fixed && mentions({ name: entry.name, text: output })) {
        violations.push({ label: `no argument fixes the type parameter \`${entry.name}\`, so the caller picks it; decode the value or return \`unknown\``, offset: entry.offset });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
