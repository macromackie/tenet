/** Find each array type that is not `readonly T[]`, each tuple type that is not `readonly [A, B]`, and each `Array<T>` or `ReadonlyArray<T>`. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { readAllTokens } from './type-tokens.mjs';

const TUPLE_STARTS = new Set(['&', '(', ',', ':', '<', '=', '=>', '?', '|', 'as', 'extends', 'keyof', 'satisfies']);
const CLOSING_ANGLES = /^>+$/u;

/**
 * The index of the first token of the type atom that ends just before `end`: a name with its
 * dotted path and type arguments, or a parenthesized, object or tuple type. It is -1 when the
 * atom is an indexed access, which this check leaves alone.
 * @param {{ all: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findAtomStart({ all, end, partners }) {
  let at = end - 1;
  const last = all[at]?.value ?? '';

  if ([')', ']', '}'].includes(last)) {
    const open = partners.get(at) ?? at;
    const before = all[open - 1];
    const isAccess = last === ']' && before !== undefined && (before.kind === 'identifier' || [')', ']'].includes(before.value)) && before.value !== 'readonly';

    return isAccess ? -1 : open;
  }

  if (CLOSING_ANGLES.test(last)) {
    let depth = 0;

    while (at >= 0) {
      const value = all[at]?.value ?? '';

      depth += CLOSING_ANGLES.test(value) ? value.length : value === '<' ? -1 : 0;

      if (depth <= 0) {
        break;
      }

      at -= 1;
    }

    at -= 1;
  }

  while (all[at - 1]?.value === '.' && all[at - 2]?.kind === 'identifier') {
    at -= 2;
  }

  return at;
}

/**
 * Tell whether the type at `index` sits in the annotation of a local variable or a `#` field,
 * which may be mutable.
 * @param {{ all: readonly import('./lib/tokenize-source.mjs').Token[], index: number, locals: readonly { end: number, start: number }[] }} input
 * @returns {boolean}
 */
function isPrivateAnnotation({ all, index, locals }) {
  let at = index;

  while (all[at - 1]?.blank === true) {
    at -= 1;
  }

  const name = all[at - 1];
  const keyword = all[at - 2];
  const offset = all[index]?.start ?? 0;
  const isLocal = name?.kind === 'identifier' && ['const', 'let', 'var'].includes(keyword?.value ?? '') && locals.some((body) => offset >= body.start && offset < body.end);

  return isLocal || (name?.value.startsWith('#') ?? false);
}

/**
 * The array and tuple types in one source that are not read-only.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { all, partners } = readAllTokens({ source });
  const locals = findFunctions({ source }).map((found) => ({ end: source.code[found.end - 1]?.end ?? 0, start: source.code[found.body]?.start ?? 0 }));
  const violations = [];

  for (const [index, token] of all.entries()) {
    const next = all[index + 1];
    const previous = all[index - 1];

    if (!token.blank) {
      continue;
    }

    if (['Array', 'ReadonlyArray'].includes(token.value) && next?.value === '<' && previous?.value !== '.') {
      violations.push({ label: `write \`readonly T[]\` instead of \`${token.value}<T>\``, offset: token.start });
    }

    if (token.value !== '[' || previous === undefined) {
      continue;
    }

    if (next?.value === ']' && !TUPLE_STARTS.has(previous.value) && previous.value !== 'readonly') {
      const isInner = all[index + 2]?.value === '[' && all[index + 3]?.value === ']';
      const isOuter = previous.value === ']' && all[index - 2]?.value === '[';
      const atom = isInner || isOuter ? -1 : findAtomStart({ all, end: index, partners });
      const isReadonly = atom !== -1 && all[atom - 1]?.value === 'readonly';

      if ((isInner || (atom !== -1 && !isReadonly)) && !isPrivateAnnotation({ all, index, locals })) {
        violations.push({ label: 'write `readonly T[]` for an array type', offset: token.start });
      }
    }

    const isTuple = next?.value !== ']' && TUPLE_STARTS.has(previous.value) && all[(partners.get(index) ?? index) + 1]?.value !== ':';

    if (isTuple && !isPrivateAnnotation({ all, index, locals })) {
      violations.push({ label: 'write `readonly [A, B]` for a tuple type', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
