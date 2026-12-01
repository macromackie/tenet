/** Find each struct that mixes public and private fields, or gives a field scoped visibility. */
import { findItems, runCheck, skipAngles } from './lib/index.mjs';

/** @typedef {import('./lib/read-source.mjs').Source} Source */

/**
 * The visibility and offset of each field between the brackets at `open` and `close`. A field
 * starts after the opening bracket and after each `,` outside nested brackets and generics.
 * @param {{ close: number, open: number, source: Source }} input
 * @returns {readonly { offset: number, visibility: string }[]}
 */
function listFields({ close, open, source }) {
  const { code, partners } = source;
  const fields = [];
  let start = true;

  for (let index = open + 1; index < close; index += 1) {
    const value = code[index]?.value ?? '';

    if (value === '#' && code[index + 1]?.value === '[') {
      index = partners.get(index + 1) ?? index;
    } else if (start) {
      const scoped = value === 'pub' && code[index + 1]?.value === '(' && code[index + 2]?.kind === 'identifier';
      const visibility = value === 'pub' ? (scoped ? `pub(${code[index + 2]?.value ?? ''})` : 'pub') : '';

      fields.push({ offset: code[index]?.start ?? 0, visibility });
      start = false;
      index = scoped ? (partners.get(index + 1) ?? index) : index;
    } else if (value === '<') {
      index = skipAngles({ code, index }) - 1;
    } else {
      start = value === ',';
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return fields;
}

/**
 * The `(` or `{` that opens a struct's fields, or -1 for a unit struct.
 * @param {{ item: import('./lib/find-items.mjs').Item, source: Source }} input
 * @returns {number}
 */
function findFieldsOpen({ item, source }) {
  const { code } = source;
  let index = item.keyword + 2;

  if (code[index]?.value === '<') {
    index = skipAngles({ code, index });
  }

  return ['(', '{'].includes(code[index]?.value ?? '') ? index : item.body;
}

/**
 * The structs of one source whose fields break the rule.
 * @param {{ source: Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const item of findItems({ source }).filter((found) => found.kind === 'struct')) {
    const open = findFieldsOpen({ item, source });
    const fields = open === -1 ? [] : listFields({ close: source.partners.get(open) ?? open, open, source });

    for (const field of fields.filter(({ visibility }) => visibility.startsWith('pub('))) {
      violations.push({ label: `a field of \`${item.name}\` is \`${field.visibility}\`; make the fields all public or all private`, offset: field.offset });
    }

    if (new Set(fields.map(({ visibility }) => visibility === '')).size > 1) {
      violations.push({ label: `\`${item.name}\` mixes public and private fields`, offset: source.code[item.keyword]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
