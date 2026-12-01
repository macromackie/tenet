/** Find each exported function and class that has no doc comment starting with a description. */
import { DIRECTIVE, readComments } from './comment-text.mjs';
import { runCheck } from './lib/index.mjs';

const MODIFIERS = new Set(['abstract', 'async', 'declare', 'default']);

/**
 * The index of the name an `export` declaration declares as a function or class, or -1.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
function readDeclaredName({ code, index, partners }) {
  let at = index + 1;

  while (MODIFIERS.has(code[at]?.value ?? '')) {
    at += 1;
  }

  const word = code[at]?.value;

  if (word === 'function' || word === 'class') {
    const star = code[at + 1]?.value === '*' ? at + 2 : at + 1;

    return code[star]?.kind === 'identifier' && code[star]?.value !== 'extends' ? star : -1;
  }

  if (!['const', 'let', 'var'].includes(word ?? '') || code[at + 1]?.kind !== 'identifier' || code[at + 2]?.value !== '=') {
    return -1;
  }

  const value = code[at + 3]?.value === 'async' ? at + 4 : at + 3;
  const single = code[value]?.kind === 'identifier' && code[value + 1]?.value === '=>';
  const parenthesized = code[value]?.value === '(' && code[(partners.get(value) ?? value) + 1]?.value === '=>';

  return code[value]?.value === 'function' || single || parenthesized ? at + 1 : -1;
}

/**
 * The exported functions and classes of one source without a described doc comment.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners, tokens } = source;
  const comments = new Map(readComments({ source }).map((comment) => [comment.start, comment]));
  const violations = [];

  for (const [index, token] of code.entries()) {
    const name = token.value === 'export' && code[index - 1]?.value !== '.' ? readDeclaredName({ code, index, partners }) : -1;

    if (name === -1) {
      continue;
    }

    if (!hasDescription({ comments, name: code[name].value, token, tokens })) {
      violations.push({ label: `exported \`${code[name].value}\` has no doc comment that starts with a description`, offset: code[name].start });
    }
  }

  return violations;
}

/**
 * Tell whether a comment is a line comment that a tool reads.
 * @param {{ comment: import('./comment-text.mjs').Comment | undefined }} input
 * @returns {boolean}
 */
function isDirective({ comment }) {
  return comment?.kind === 'line' && DIRECTIVE.test(comment.lines[0]?.text ?? '');
}

/**
 * Tell whether the comment right above an export starts with prose. Overload signatures that
 * type stripping erased sit between the comment and the implementation.
 * @param {{ comments: ReadonlyMap<number, import('./comment-text.mjs').Comment>, name: string, token: import('./lib/tokenize-source.mjs').Token, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function hasDescription({ comments, name, token, tokens }) {
  let at = tokens.indexOf(token) - 1;
  const erased = [];

  while (at >= 0 && (tokens[at]?.kind === 'comment' ? isDirective({ comment: comments.get(tokens[at].start) }) : tokens[at]?.blank === true)) {
    if (tokens[at]?.kind !== 'comment') {
      erased.push(tokens[at]?.value);
    }

    at -= 1;
  }

  if (erased.length > 0 && !erased.includes(name)) {
    return false;
  }

  const comment = comments.get(tokens[at]?.start ?? -1);
  const body = comment?.lines.find((line) => line.text !== '');

  return comment?.kind === 'doc' && body !== undefined && !body.text.startsWith('@');
}

await runCheck({ inspect });
