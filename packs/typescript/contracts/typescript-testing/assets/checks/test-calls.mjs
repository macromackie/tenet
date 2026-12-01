/** The suite, case, hook and step calls of a test file, with their name and callback body. */

/** Test files are named `*.test.*` or `*.spec.*`. */
export const TEST_FILE = /\.(?:spec|test)\.[cm]?[jt]sx?$/u;

const SUITE_ROOTS = new Set(['describe', 'fdescribe', 'xdescribe']);
const CASE_ROOTS = new Set(['fit', 'it', 'test', 'xit', 'xtest']);
const HOOKS = new Set(['afterAll', 'afterEach', 'beforeAll', 'beforeEach']);
const CASE_MEMBERS = new Set(['concurrent', 'each', 'failing', 'fails', 'fixme', 'for', 'only', 'runIf', 'sequential', 'serial', 'skip', 'skipIf', 'todo']);
const TABLE_MEMBERS = new Set(['each', 'for', 'runIf', 'skipIf']);

/**
 * One call. `kind` is `suite`, `case`, `hook`, `step` or `annotation`, which is a skip such as `test.skip(condition)` that names no case. `index` is the root token in `code`, `open`
 * and `close` the parentheses of the call that takes the name and callback, `args` the token ranges
 * of its arguments, and `body` the token range of its callback when it has one.
 * @typedef {{ args: readonly { end: number, start: number }[], body: { end: number, start: number } | undefined, close: number, index: number, kind: 'annotation' | 'case' | 'hook' | 'step' | 'suite', members: readonly string[], name: string | undefined, open: number, root: string }} TestCall
 */

/**
 * The index after a call's table: the parentheses or tagged template that follows `each`, `for`, `skipIf` or `runIf`.
 * @param {{ at: number, code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function skipTable({ at, code, partners }) {
  if (code[at]?.value === '(') {
    return (partners.get(at) ?? at) + 1;
  }

  let cursor = at;

  while (code[cursor]?.kind === 'template' && code[cursor].value.endsWith('${')) {
    cursor += 1;

    while (code[cursor] !== undefined && !(code[cursor].kind === 'template' && !code[cursor].value.endsWith('${'))) {
      cursor += 1;
    }
  }

  return code[cursor]?.kind === 'template' ? cursor + 1 : at;
}

/**
 * The token ranges of the top-level arguments between a call's parentheses.
 * @param {{ close: number, code: readonly import('./lib/tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly { end: number, start: number }[]}
 */
function listArguments({ close, code, open, partners }) {
  const args = [];
  let start = open + 1;

  for (let index = open + 1; index <= close; index += 1) {
    if (index === close || code[index]?.value === ',') {
      if (index > start) {
        args.push({ end: index, start });
      }

      start = index + 1;
    } else {
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return args;
}

/**
 * The token range of the body of a function written as an argument, or undefined for another argument.
 * @param {{ arg: { end: number, start: number }, code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number> }} input
 * @returns {{ end: number, start: number } | undefined}
 */
function readBody({ arg, code, partners }) {
  for (let index = arg.start; index < arg.end; index += 1) {
    const value = code[index]?.value;

    if (value === '=>' && code[index]?.kind === 'punctuator') {
      return code[index + 1]?.value === '{' ? { end: partners.get(index + 1) ?? arg.end, start: index + 2 } : { end: arg.end, start: index + 1 };
    }

    if (value === 'function' && code[index]?.kind === 'identifier') {
      let open = index;

      while (open < arg.end && code[open]?.value !== '{') {
        open = code[open]?.value === '(' ? (partners.get(open) ?? open) + 1 : open + 1;
      }

      return { end: partners.get(open) ?? arg.end, start: open + 1 };
    }

    index = Math.max(index, partners.get(index) ?? index);
  }

  return undefined;
}

/**
 * The text of a string or template token without its quotes, or undefined for any other token.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {string | undefined}
 */
export function readText({ token }) {
  const plain = token?.kind === 'string' || (token?.kind === 'template' && !token.value.endsWith('${') && !token.value.startsWith('}'));

  return plain ? token.value.slice(1, -1) : undefined;
}

/**
 * Every suite, case, hook and step call in a source, in source order.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly TestCall[]}
 */
export function listTestCalls({ source }) {
  const { code, partners } = source;
  const calls = [];

  for (const [index, token] of code.entries()) {
    const root = token.value;

    if (token.kind !== 'identifier' || code[index - 1]?.value === '.' || !(SUITE_ROOTS.has(root) || CASE_ROOTS.has(root) || HOOKS.has(root))) {
      continue;
    }

    const members = [];
    let at = index + 1;

    while (code[at]?.value === '.' && code[at + 1]?.kind === 'identifier') {
      members.push(code[at + 1].value);
      at += 2;

      if (TABLE_MEMBERS.has(members.at(-1) ?? '')) {
        at = skipTable({ at, code, partners });
      }
    }

    const close = code[at]?.value === '(' ? partners.get(at) : undefined;
    const kind = classify({ members, root });

    if (close !== undefined && kind !== undefined) {
      const args = listArguments({ close, code, open: at, partners });
      const bodies = args.map((arg) => readBody({ arg, code, partners })).filter((body) => body !== undefined);

      const name = readText({ token: code[at + 1] });
      const annotation = kind === 'case' && name === undefined && members.some((member) => ['fixme', 'skip'].includes(member));

      calls.push({ args, body: bodies.at(-1), close, index, kind: annotation ? 'annotation' : kind, members, name, open: at, root });
    }
  }

  return calls;
}

/**
 * What a chain such as `it.skip` or `test.describe.serial` declares, or undefined when it declares nothing.
 * @param {{ members: readonly string[], root: string }} input
 * @returns {TestCall['kind'] | undefined}
 */
function classify({ members, root }) {
  if (members.includes('configure') || members.includes('use')) {
    return undefined;
  }

  if (SUITE_ROOTS.has(root) || members.includes('describe')) {
    return 'suite';
  }

  if (HOOKS.has(root) || members.some((member) => HOOKS.has(member))) {
    return 'hook';
  }

  if (members.includes('step')) {
    return 'step';
  }

  return members.every((member) => CASE_MEMBERS.has(member)) ? 'case' : undefined;
}
