/** Find each `img` without `alt`, `a` without `href` and `button` without `type`. */
import { runCheck } from './lib/index.mjs';
import { listOpeningTags } from './jsx-attributes.mjs';

const REQUIRED = new Map([
  ['a', 'href'],
  ['button', 'type'],
  ['img', 'alt'],
]);

/**
 * The elements of one source that lack the attribute their tag requires.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const tag of listOpeningTags({ source })) {
    const required = REQUIRED.get(tag.name);
    const hasIt = tag.attributes.some((attribute) => attribute.name === required);
    const spread = tag.attributes.some((attribute) => attribute.kind === 'spread');

    if (required !== undefined && !hasIt && !spread) {
      violations.push({ label: `\`<${tag.name}>\` has no \`${required}\` attribute`, offset: source.code[tag.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
