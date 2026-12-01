/** Find each attribute value written as an object or array literal inside a function. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { listOpeningTags } from './jsx-attributes.mjs';

/**
 * The attributes of one source whose value is `{{...}}` or `{[...]}` inside a function body.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const functions = findFunctions({ source });
  const violations = [];

  for (const tag of listOpeningTags({ source })) {
    for (const attribute of tag.attributes.filter((entry) => entry.kind === 'expression')) {
      const first = code[attribute.start + 1]?.value;
      const written = (first === '{' || first === '[') && code[attribute.start + 1]?.kind === 'punctuator';
      const inside = functions.some((found) => found.body <= attribute.start && attribute.end < found.end);

      if (written && inside) {
        violations.push({ label: `\`${attribute.name}\` gets a new ${first === '{' ? 'object' : 'array'} on every render; use a module-level constant or \`useMemo\``, offset: code[attribute.nameIndex]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
