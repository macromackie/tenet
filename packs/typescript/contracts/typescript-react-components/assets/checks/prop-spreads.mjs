/** Find each JSX spread that is not a call expression, and each spread in a story that is not `args`. */
import { runCheck } from './lib/index.mjs';
import { listOpeningTags } from './jsx-attributes.mjs';

const STORY = /\.stories\.tsx$/u;

/**
 * Tell whether the tokens from `start` to `end` are one call: a chain of names and member
 * accesses that ends in an argument list, such as `pick(props)` or `a.b?.(c)(d)`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {boolean}
 */
function isCall({ code, end, partners, start }) {
  const last = code[end - 1];
  const open = partners.get(end - 1);

  if (last?.value !== ')' || open === undefined || open <= start) {
    return false;
  }

  for (let at = start; at < end; at += 1) {
    const token = code[at];

    if (partners.has(at) && (partners.get(at) ?? at) > at) {
      at = partners.get(at) ?? at;
    } else if (!(token?.kind === 'identifier' || ['.', '?.'].includes(token?.value ?? '')) || token?.value === 'new') {
      return false;
    }
  }

  return code[open - 1]?.kind === 'identifier' || [')', ']'].includes(code[open - 1]?.value ?? '');
}

/**
 * The spread attributes of one source that the clause does not allow.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const story = STORY.test(source.path);
  const violations = [];

  for (const tag of listOpeningTags({ source })) {
    for (const attribute of tag.attributes.filter((entry) => entry.kind === 'spread' && code[entry.start + 1]?.value === '...')) {
      const from = attribute.start + 2;
      const isArgs = attribute.end === from + 1 && code[from]?.value === 'args';
      const allowed = story ? isArgs : isCall({ code, end: attribute.end, partners, start: from });

      if (!allowed) {
        const what = story ? 'a story spreads only its `args`' : 'spread the result of a call that picks the props';

        violations.push({ label: `this spread passes props nobody chose; ${what}`, offset: code[attribute.start]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
