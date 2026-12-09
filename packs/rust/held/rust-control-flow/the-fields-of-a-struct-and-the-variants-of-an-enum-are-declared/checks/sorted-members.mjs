/** Find each struct field and enum variant that is declared out of ascending code point order. */
import { findItems, runCheck } from './lib/index.mjs';

/**
 * The code points of a name, for a comparison that ignores UTF-16 surrogate order.
 * @param {{ name: string }} input
 * @returns {readonly number[]}
 */
function listPoints({ name }) {
  return [...name].map((char) => char.codePointAt(0) ?? 0);
}

/**
 * Tell whether `left` sorts after `right` by code point.
 * @param {{ left: string, right: string }} input
 * @returns {boolean}
 */
function isAfter({ left, right }) {
  const [first, second] = [listPoints({ name: left }), listPoints({ name: right })];

  for (const [index, point] of first.entries()) {
    const other = second[index];

    if (other === undefined || point !== other) {
      return other === undefined || point > other;
    }
  }

  return false;
}

/**
 * The first token of each comma-separated entry of a body: its name for a field or variant.
 * @param {{ body: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function listNames({ body, source }) {
  const { code, partners } = source;
  const close = partners.get(body) ?? body;
  const names = [];
  let angles = 0;
  let fresh = true;

  for (let index = body + 1; index < close; index += 1) {
    const value = code[index]?.value ?? '';

    if (fresh && value === '#') {
      index = partners.get(index + 1) ?? index;
    } else if (fresh && value === 'pub') {
      index += code[index + 1]?.value === '(' ? (partners.get(index + 1) ?? index) - index : 0;
    } else if (fresh && code[index]?.kind === 'identifier') {
      names.push(code[index]);
      fresh = false;
    } else {
      angles += ({ '<': 1, '<<': 2, '>': -1, '>>': -2 })[value] ?? 0;
      fresh = fresh || (value === ',' && angles <= 0);
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return names;
}

/**
 * The out-of-order fields and variants of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const item of findItems({ source }).filter((found) => (found.kind === 'struct' || found.kind === 'enum') && found.body !== -1)) {
    const names = listNames({ body: item.body, source });

    for (const [index, name] of names.entries()) {
      const before = names[index - 1];

      if (before !== undefined && isAfter({ left: before.name, right: name.name })) {
        violations.push({ label: `${item.kind === 'struct' ? 'field' : 'variant'} \`${name.name}\` of \`${item.name}\` is declared after \`${before.name}\`; declare them in ascending order`, offset: name.start });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
