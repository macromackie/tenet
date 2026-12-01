/** Find each exported function or method that leaves its return type or a parameter type to inference. */
import { findFunctions, runCheck } from './lib/index.mjs';

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

const TYPED = /^\s*\??\s*:/u;

/**
 * The token ranges of the exported classes' bodies.
 * @param {{ code: readonly Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {readonly [number, number][]}
 */
function readExportedClasses({ code, partners }) {
  const bodies = [];

  for (const [index, token] of code.entries()) {
    if (token.value === 'class' && ['export', 'default'].includes(code[index - 1]?.value ?? '')) {
      let open = index + 1;

      while (open < code.length && code[open]?.value !== '{') {
        open += 1;
      }

      bodies.push([open, partners.get(open) ?? open]);
    }
  }

  return bodies;
}

/**
 * The index of the bracket that directly encloses the token at `at`.
 * @param {{ at: number, code: readonly Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function findEnclosing({ at, code, partners }) {
  let index = at - 1;

  while (index >= 0) {
    const mate = partners.get(index);

    if (mate === undefined) {
      index -= 1;
    } else if (mate < index) {
      index = mate - 1;
    } else {
      return index;
    }
  }

  return -1;
}

/**
 * How the function was exported: `function` for an exported declaration, `arrow` for an
 * exported constant, `method` for a method of an exported class, or an empty string. A constant
 * with a declared type, such as `export const f: Handler = async (request) => …`, takes its
 * signature from that type, so it counts as not exported here.
 * @param {{ classes: readonly [number, number][], code: readonly Token[], found: import('./lib/find-functions.mjs').FoundFunction, partners: ReadonlyMap<number, number>, text: string }} input
 * @returns {string}
 */
function readExport({ classes, code, found, partners, text }) {
  let at = found.name === found.open ? found.open - 1 : found.name - 1;

  while (['*', 'async', 'function'].includes(code[at]?.value ?? '')) {
    at -= 1;
  }

  if (['export', 'default'].includes(code[at]?.value ?? '') && found.name !== found.open) {
    return 'function';
  }

  if (code[at]?.value === '=' && code[at - 2]?.value === 'const' && code[at - 3]?.value === 'export') {
    // `code` holds no types, so a declared type lies in the text between the name and `=`.
    return TYPED.test(text.slice(code[at - 1]?.end, code[at]?.start)) ? '' : 'arrow';
  }

  const enclosing = findEnclosing({ at: found.name, code, partners });
  const inClass = classes.some(([open]) => enclosing === open);
  const method = inClass && found.name !== found.open && code[found.name - 1]?.value !== '.' && !['=', ':', '('].includes(code[found.name - 1]?.value ?? '');

  return method ? 'method' : '';
}

/**
 * The parameters of a function that have neither a type nor a default.
 * @param {{ code: readonly Token[], found: import('./lib/find-functions.mjs').FoundFunction, partners: ReadonlyMap<number, number>, text: string }} input
 * @returns {readonly Token[]}
 */
function readUntyped({ code, found, partners, text }) {
  if (found.open === found.close) {
    return [code[found.open]].filter((token) => token !== undefined);
  }

  const untyped = [];
  let start = found.open + 1;

  for (let index = start; index <= found.close; index += 1) {
    if (index === found.close || code[index]?.value === ',') {
      const binding = code[start]?.value === '...' ? start + 1 : start;
      const last = partners.get(binding) ?? binding;
      const typed = TYPED.test(text.slice(code[last]?.end, code[last + 1]?.start));

      if (binding < index && !typed && code[last + 1]?.value !== '=') {
        untyped.push(code[binding]);
      }

      start = index + 1;
    } else {
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return untyped.filter((token) => token !== undefined);
}

/**
 * The exported functions and methods in one source with a missing return or parameter type.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, text } = source;
  const classes = readExportedClasses({ code, partners });
  const violations = [];

  for (const found of findFunctions({ source })) {
    const kind = readExport({ classes, code, found, partners, text });
    const name = code[found.name]?.value ?? '';
    const head = text.slice(code[found.close]?.end, code[found.body]?.start);
    const needsReturn = name !== 'constructor' && code[found.name - 1]?.value !== 'set';

    if (kind !== '' && needsReturn && !TYPED.test(head)) {
      violations.push({ label: 'this exported function declares no return type', offset: code[found.close]?.start ?? 0 });
    }

    for (const token of kind === '' ? [] : readUntyped({ code, found, partners, text })) {
      violations.push({ label: `the parameter \`${token.value}\` of this exported function has no type and no default`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
