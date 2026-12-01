/** Find each number other than -1, 0 and 1 that is not the whole value of a `const` or `static`, a discriminant or an index. */
import { findAttributes, findItems, findTestSpans, isInSpans, isTestPath, readTestFiles, runCheck } from './lib/index.mjs';

const ALLOWED = new Set([0, 1]);
const KEYWORDS = new Set(['as', 'break', 'else', 'in', 'let', 'match', 'move', 'mut', 'ref', 'return', 'yield']);
const RANGES = new Set(['..', '..=']);
const TYPE_STARTS = new Set(['&', '(', '*', '[', 'dyn', 'fn', 'impl']);
const TYPE_LEADS = new Set(['&', 'mut']);

/**
 * Tell whether the `[` at `open` starts an array type such as `[&str; 3]`: it follows `:`, `->`, `<` or `,` past any
 * `&`, `mut` and lifetime, and the part before its `;` starts with a type, not a value.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], open: number }} input
 * @returns {boolean}
 */
function isArrayType({ code, open }) {
  let before = open - 1;

  while (TYPE_LEADS.has(code[before]?.value ?? '') || code[before]?.kind === 'lifetime') {
    before -= 1;
  }

  const element = code[open + 1];
  const isTypeStart = TYPE_STARTS.has(element?.value ?? '') || (element?.kind === 'identifier' && element.value !== 'None');

  return [':', '->', '<', ','].includes(code[before]?.value ?? '') && isTypeStart;
}

/**
 * For each token, the index of the innermost bracket that holds it, or -1.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {readonly number[]}
 */
function readEnclosing({ code, partners }) {
  const stack = [];
  const enclosing = [];

  for (const [index, token] of code.entries()) {
    if ([')', ']', '}'].includes(token.value) && partners.has(index)) {
      stack.pop();
    }

    enclosing.push(stack.at(-1) ?? -1);

    if (['(', '[', '{'].includes(token.value) && partners.has(index)) {
      stack.push(index);
    }
  }

  return enclosing;
}

/**
 * The numeric value of a number token: hexadecimal, octal and binary integers, and decimal
 * integers and floats, without their suffix.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {number}
 */
function readNumber({ token }) {
  const text = token.value.replaceAll('_', '');
  const radix = /^0(?<letter>[xob])(?<digits>[\da-f]+)/iu.exec(text)?.groups;

  if (radix?.letter !== undefined) {
    return Number.parseInt(radix.digits ?? '0', { b: 2, o: 8, x: 16 }[radix.letter.toLowerCase()] ?? 10);
  }

  return Number(/^\d*\.?\d*(?:e[+-]?\d+)?/iu.exec(text)?.[0] ?? '0');
}

/**
 * Tell whether a token can end an operand, so that a `[` after it indexes.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function endsOperand({ token }) {
  return token !== undefined && ((token.kind === 'identifier' && !KEYWORDS.has(token.value)) || [')', ']', '?'].includes(token.value));
}

/**
 * Tell whether the number at `index` is an argument of a generic list, such as `::<4>` or `Buffer<u8, 16>`: walking
 * back over the list reaches a `<` after `::` or after a capitalized type name.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number }} input
 * @returns {boolean}
 */
function isGenericList({ code, index }) {
  let depth = 0;

  for (let at = index - 1; at >= 0; at -= 1) {
    const value = code[at]?.value ?? '';

    if (value === '>') {
      depth += 1;
    } else if (value === '<' && depth > 0) {
      depth -= 1;
    } else if (value === '<') {
      const name = code[at - 1];

      return name?.value === '::' || (name?.kind === 'identifier' && /^[A-Z]/u.test(name.value));
    } else if ([';', '{', '}', '(', ')', '='].includes(value)) {
      return false;
    }
  }

  return false;
}

/**
 * The indexes of the number tokens a source may hold: inside attributes, as the whole value of a
 * `const` or `static`, as an enum discriminant, as a tuple index, alone in an index `[...]`, in a type
 * as an array length or a const generic argument, or as the whole value of a struct field.
 * @param {{ items: readonly import('./lib/find-items.mjs').Item[], source: import('./lib/read-source.mjs').Source }} input
 * @returns {Set<number>}
 */
function listAllowed({ items, source }) {
  const { code, partners } = source;
  const allowed = new Set();

  for (const attribute of findAttributes({ source })) {
    for (let index = attribute.open; index <= attribute.close; index += 1) {
      allowed.add(index);
    }
  }

  const enclosing = readEnclosing({ code, partners });

  for (const [index, token] of code.entries()) {
    const open = enclosing[index] ?? -1;
    const isLength = code[index - 1]?.value === ';' && code[index + 1]?.value === ']' && code[open]?.value === '[' && isArrayType({ code, open });
    const isGeneric = ['<', ','].includes(code[index - 1]?.value ?? '') && ['>', ','].includes(code[index + 1]?.value ?? '') && isGenericList({ code, index });
    const isField = code[index - 1]?.value === ':' && code[index - 2]?.kind === 'identifier' && code[open]?.value === '{' && [',', '}'].includes(code[index + 1]?.value ?? '');

    if (token.kind === 'number' && (isLength || isGeneric || isField)) {
      allowed.add(index);
    }

    const close = token.value === '[' && endsOperand({ token: code[index - 1] }) ? partners.get(index) : undefined;
    const inside = close === undefined ? [] : code.slice(index + 1, close);

    if (token.kind === 'number' && code[index - 1]?.value === '.') {
      allowed.add(index);
    } else if (close !== undefined && inside.every((found) => found.kind === 'number' || RANGES.has(found.value))) {
      inside.forEach((_, offset) => allowed.add(index + 1 + offset));
    }
  }

  for (const item of items) {
    if (item.kind === 'const' || item.kind === 'static') {
      let equals = item.keyword;

      while (equals < item.end && code[equals]?.value !== '=') {
        equals += 1;
      }

      const value = code.slice(equals + 1, item.end);

      if (value.at(-1)?.kind === 'number' && (value.length === 1 || (value.length === 2 && value[0]?.value === '-'))) {
        allowed.add(equals + value.length);
      }
    }

    if (item.kind === 'macro_rules') {
      for (let index = item.first; index <= item.end; index += 1) {
        allowed.add(index);
      }
    }

    if (item.kind === 'enum' && item.body !== -1) {
      for (let index = item.body + 1; index < item.end; index += 1) {
        if (code[index]?.value === '=') {
          let last = index + 1;

          while (last < item.end && code[last]?.value !== ',') {
            last += 1;
          }

          const value = code.slice(index + 1, last);

          if (value.at(-1)?.kind === 'number' && (value.length === 1 || (value.length === 2 && value[0]?.value === '-'))) {
            allowed.add(last - 1);
          }

          index = last;
        } else {
          index = Math.max(index, partners.get(index) ?? index);
        }
      }
    }
  }

  return allowed;
}

/**
 * The bare numbers of one source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  if ((await readTestFiles({ scope }))(source.path)) {
    return [];
  }

  const items = findItems({ source });
  const spans = findTestSpans({ items });
  const allowed = listAllowed({ items, source });
  const violations = [];

  for (const [index, token] of source.code.entries()) {
    if (token.kind === 'number' && !ALLOWED.has(readNumber({ token })) && !allowed.has(index) && !isInSpans({ index, spans })) {
      violations.push({ label: `the number ${token.value} is not the whole value of a named \`const\` or \`static\`; name it`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
