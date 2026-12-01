/** Find each click handler on a non-interactive element that lacks a `role` or a keyboard handler. */
import { runCheck } from './lib/index.mjs';
import { listOpeningTags } from './jsx-attributes.mjs';

const STATIC_ELEMENTS = new Set([
  'article', 'aside', 'dd', 'div', 'dl', 'dt', 'footer', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6', 'header', 'img', 'li', 'main', 'nav', 'ol', 'p', 'section', 'span', 'table', 'tbody', 'td', 'th', 'thead', 'tr', 'ul',
]);
const KEY_HANDLERS = new Set(['onKeyDown', 'onKeyPress', 'onKeyUp']);

/**
 * The static elements of one source that have `onClick` without a `role` and a key handler.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const tag of listOpeningTags({ source })) {
    const names = new Set(tag.attributes.map((attribute) => attribute.name));
    const click = tag.attributes.find((attribute) => attribute.name === 'onClick');
    const spread = tag.attributes.some((attribute) => attribute.kind === 'spread');

    if (!STATIC_ELEMENTS.has(tag.name) || click === undefined || spread) {
      continue;
    }

    const missing = [names.has('role') ? '' : 'a `role`', [...KEY_HANDLERS].some((name) => names.has(name)) ? '' : 'a keyboard handler'].filter((part) => part !== '');

    if (missing.length > 0) {
      violations.push({ label: `\`<${tag.name}>\` is not interactive and has \`onClick\` without ${missing.join(' and ')}; use a \`button\` or add both`, offset: source.code[click.nameIndex]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
