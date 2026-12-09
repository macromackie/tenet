/** Find runtime code inside a `types` file, and non-constant declarations or statements inside a `constants` file. */
import path from 'node:path';
import { runCheck, splitStatements } from './lib/index.mjs';

const TYPES_FILE = /^(?:types|.+\.types)\.[cm]?tsx?$/u;
const CONSTANTS_FILE = /^(?:constants|.+\.constants)\.[cm]?tsx?$/u;

/**
 * Tell whether a `const` declaration binds a function value (`const f = () => ...` or `const f = function ...`).
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {boolean}
 */
function initializesFunction({ code, end, partners, start }) {
  let index = start;

  while (index < end && code[index]?.value !== '=') {
    index = Math.max(index, partners.get(index) ?? index) + 1;
  }

  let valueStart = index + 1;

  if (code[valueStart]?.value === 'async') {
    valueStart += 1;
  }

  const head = code[valueStart];

  if (head === undefined) {
    return false;
  }

  if (head.value === 'function') {
    return true;
  }

  if (head.value === '(') {
    const close = partners.get(valueStart);

    return close !== undefined && code[close + 1]?.value === '=>';
  }

  return head.kind === 'identifier' && code[valueStart + 1]?.value === '=>';
}

/**
 * Tell whether a top-level statement in `code` is an empty `export {}` or an `import` statement.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, start: number }} input
 * @returns {boolean}
 */
function isModuleBookkeeping({ code, end, start }) {
  const first = code[start]?.value;
  const second = code[start + 1]?.value;

  if (first === 'import' || first === ';') {
    return true;
  }

  return first === 'export' && second === '{' && code[start + 2]?.value === '}' && start + 3 >= end - 1;
}

/**
 * Tell whether a top-level statement in a `types` file is a pure schema constant (`const X = Schema.*(...)` or `z.*(...)`)
 * or an empty tagged-error class (`class X extends Data.TaggedError(...) {}`).
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {boolean}
 */
function isTypeLevelDeclaration({ code, end, partners, start }) {
  const at = code[start]?.value === 'export' ? start + 1 : start;
  const keyword = code[at]?.value;

  if (keyword === 'class') {
    const bodyOpen = code.slice(at, end).findIndex((token) => token.value === '{');

    if (bodyOpen === -1) {
      return false;
    }

    const openIndex = at + bodyOpen;
    const closeIndex = partners.get(openIndex) ?? openIndex;
    const isEmptyBody = closeIndex === openIndex + 1;
    const extendsTagged = code.slice(at, openIndex).some((token, offset, slice) => token.value === 'TaggedError' && slice[offset - 1]?.value === '.');

    return isEmptyBody && extendsTagged;
  }

  if (keyword === 'const') {
    const equals = code.slice(at, end).findIndex((token) => token.value === '=');

    if (equals === -1) {
      return false;
    }

    const rhs = code[at + equals + 1]?.value;
    const dot = code[at + equals + 2]?.value;

    return (rhs === 'Schema' || rhs === 'z') && dot === '.';
  }

  return false;
}

/**
 * Check a `types` file: after type stripping, no runtime statements remain except empty module markers,
 * schema declarations, and empty tagged-error type classes.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspectTypesFile({ source }) {
  const { code, partners, text } = source;
  const statements = splitStatements({ code, end: code.length, partners, start: 0, text });
  const violations = [];

  for (const statement of statements) {
    if (isModuleBookkeeping({ code, end: statement.end, start: statement.start })) {
      continue;
    }

    if (isTypeLevelDeclaration({ code, end: statement.end, partners, start: statement.start })) {
      continue;
    }

    const head = code[statement.start];

    violations.push({ label: 'a types file declares only types; move runtime code to its own module', offset: head?.start ?? 0 });
  }

  return violations;
}

/**
 * Check a `constants` file: every top-level statement is an import, `export { ... }`, or `const` (non-function).
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspectConstantsFile({ source }) {
  const { code, partners, text } = source;
  const statements = splitStatements({ code, end: code.length, partners, start: 0, text });
  const violations = [];

  for (const statement of statements) {
    const { end, start } = statement;
    const first = code[start]?.value;
    const second = code[start + 1]?.value;

    if (first === ';' || first === 'import') {
      continue;
    }

    if (first === 'export' && second === '{') {
      continue;
    }

    const isConst = first === 'const' || (first === 'export' && second === 'const');

    if (isConst && !initializesFunction({ code, end, partners, start })) {
      continue;
    }

    violations.push({ label: 'a constants file declares only named constants; move functions and side effects out', offset: code[start]?.start ?? 0 });
  }

  return violations;
}

/**
 * Inspect `types` and `constants` files for stray runtime declarations or side effects.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const base = path.posix.basename(source.path);

  if (TYPES_FILE.test(base)) {
    return inspectTypesFile({ source });
  }

  if (CONSTANTS_FILE.test(base)) {
    return inspectConstantsFile({ source });
  }

  return [];
}

await runCheck({
  inspect,
  skip: (file) => {
    const base = path.posix.basename(file);

    return !TYPES_FILE.test(base) && !CONSTANTS_FILE.test(base);
  },
});
