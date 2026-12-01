/** Read `const` declarations, bare numbers and member chains for the constants-and-values checks. */
import { breaksStatement, splitStatements } from './lib/index.mjs';

/**
 * One `const` declarator: the token indexes of its name, when it is a plain identifier, and of
 * its initializer, `end` exclusive.
 * @typedef {{ readonly end: number, readonly isModuleLevel: boolean, readonly nameIndex: number | undefined, readonly start: number }} ConstDeclarator
 */

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

const TEST_FILE = /(?:^|\/)(?:tests?\/|[^/]+\.(?:test|spec)\.[^/]+$)/u;
const KEYWORDS = new Set(['await', 'case', 'delete', 'do', 'else', 'in', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);
const MEMBER_LINKS = new Set(['.', '?.']);

/**
 * Whether a file is a test file, which these checks leave out.
 * @param {string} file The path relative to the scope.
 * @returns {boolean}
 */
export function isTestFile(file) {
  return TEST_FILE.test(file);
}

/**
 * The value of a number token, without separators or a BigInt suffix.
 * @param {Token} token
 * @returns {number}
 */
export function readNumber(token) {
  return Number(token.value.replaceAll('_', '').replace(/n$/u, ''));
}

/**
 * Whether the `[` at `index` opens an array literal rather than an index.
 * @param {{ code: readonly Token[], index: number }} input
 * @returns {boolean}
 */
export function opensArray({ code, index }) {
  const previous = code[index - 1];

  if (previous === undefined) {
    return true;
  }

  if (previous.kind === 'identifier') {
    return KEYWORDS.has(previous.value);
  }

  return previous.kind === 'punctuator' && ![')', ']', '}'].includes(previous.value);
}

/**
 * The identifiers of the member chain that ends just before `index`, such as `request`, `method`
 * and `toUpperCase` in `request.method.toUpperCase()`. Call parentheses are jumped over.
 * @param {{ code: readonly Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly string[]}
 */
export function readChainBefore({ code, index, partners }) {
  const names = [];
  let at = index - 1;

  while (at >= 0) {
    const token = code[at];

    if (token.value === ')' && partners.has(at)) {
      at = (partners.get(at) ?? at) - 1;
    } else if (token.kind === 'identifier' && !KEYWORDS.has(token.value)) {
      names.push(token.value);
      at -= 1;

      if (!MEMBER_LINKS.has(code[at]?.value ?? '')) {
        break;
      }

      at -= 1;
    } else {
      break;
    }
  }

  return names;
}

/**
 * The identifiers of the member chain that starts at `index`, such as `response` and `status` in `response.status`.
 * @param {{ code: readonly Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly string[]}
 */
export function readChainAfter({ code, index, partners }) {
  const names = [];
  let at = index;

  while (code[at]?.kind === 'identifier' && !KEYWORDS.has(code[at].value)) {
    names.push(code[at].value);
    at += 1;

    if (code[at]?.value === '(' && partners.has(at)) {
      at = (partners.get(at) ?? at) + 1;
    }

    if (!MEMBER_LINKS.has(code[at]?.value ?? '')) {
      break;
    }

    at += 1;
  }

  return names;
}

/**
 * The end of the initializer that starts at `start`: the first `,` or `;` outside brackets, a
 * bracket that closes an enclosing one, or a line break where JavaScript ends the statement.
 * @param {{ code: readonly Token[], partners: ReadonlyMap<number, number>, start: number, text: string }} input
 * @returns {number}
 */
function findInitializerEnd({ code, partners, start, text }) {
  let at = start;

  while (at < code.length) {
    const partner = partners.get(at);

    if (at > start && breaksStatement({ next: code[at], previous: code[at - 1], text })) {
      break;
    }

    if (code[at].value === ',' || code[at].value === ';' || (partner !== undefined && partner < at)) {
      break;
    }

    at = partner === undefined ? at + 1 : partner + 1;
  }

  return at;
}

/**
 * Every `const` declarator in one source, with whether it sits at the module's top level.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly ConstDeclarator[]}
 */
export function listConstDeclarators({ source }) {
  const { code, partners, text } = source;
  const topLevel = new Set();
  const declarators = [];

  for (const statement of splitStatements({ code, end: code.length, partners, start: 0, text })) {
    topLevel.add(code[statement.start].value === 'export' ? statement.start + 1 : statement.start);
  }

  for (const [index, token] of code.entries()) {
    if (token.value !== 'const' || token.kind !== 'identifier') {
      continue;
    }

    let at = index + 1;

    while (at < code.length) {
      const isPattern = code[at].value === '[' || code[at].value === '{';
      const nameIndex = code[at].kind === 'identifier' ? at : undefined;
      const afterName = isPattern ? (partners.get(at) ?? at) + 1 : at + 1;

      if ((nameIndex === undefined && !isPattern) || code[afterName]?.value !== '=') {
        break;
      }

      const end = findInitializerEnd({ code, partners, start: afterName + 1, text });

      declarators.push({ end, isModuleLevel: topLevel.has(index), nameIndex, start: afterName + 1 });

      if (code[end]?.value !== ',') {
        break;
      }

      at = end + 1;
    }
  }

  return declarators;
}
