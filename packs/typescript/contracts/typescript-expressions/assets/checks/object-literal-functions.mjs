/** Find each method and function-valued property of an object literal. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { listParameterLists } from './call-parens.mjs';

const BEFORE_OBJECT = new Set(['=', '(', ',', '[', 'return', '?', '||', '&&', '??', '...', 'default', 'yield', 'await', 'throw']);
const NOT_METHODS = new Set(['catch', 'for', 'function', 'if', 'switch', 'while', 'with']);

/**
 * Tell whether the value that starts at `start` is a function expression or an arrow.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {boolean}
 */
function startsFunction({ code, partners, start }) {
  const at = code[start]?.value === 'async' && code[start + 1]?.value !== '=>' ? start + 1 : start;

  if (code[at]?.value === 'function') {
    return true;
  }

  const close = code[at]?.value === '(' ? partners.get(at) : at;

  return (code[at]?.value === '(' || code[at]?.kind === 'identifier') && code[(close ?? at) + 1]?.value === '=>';
}

/**
 * The index of the `(` that a method starts with, or -1 when the member at `start` is no method.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {number}
 */
function findMethodParen({ code, partners, start }) {
  let at = start;

  if (code[at]?.value === 'async' && code[at + 1]?.value !== '(') {
    at += 1;
  }

  if (code[at]?.value === '*') {
    at += 1;
  }

  const name = code[at];
  const open = name?.value === '[' ? (partners.get(at) ?? at) + 1 : at + 1;
  const named = name?.value === '[' || (name?.kind !== 'punctuator' && !NOT_METHODS.has(name?.value ?? ''));

  return named && code[open]?.value === '(' && code[(partners.get(open) ?? open) + 1]?.value === '{' ? open : -1;
}

/**
 * The object literals of one source, as the indexes of their opening braces.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], parameterLists: ReadonlySet<number>, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly number[]}
 */
function findObjectLiterals({ code, parameterLists, partners }) {
  const literals = new Set();
  const parents = [];

  for (const [index, token] of code.entries()) {
    const before = code[index - 1];
    const wrapper = parents.at(-1);
    const afterParameters = parameterLists.has(index - 1) || parameterLists.has(wrapper);
    const colon = before?.value === ':' && literals.has(wrapper);
    const container = before?.value === '{' && code[index - 2]?.kind.startsWith('jsx');

    if (token.value === '{' && !afterParameters && (BEFORE_OBJECT.has(before?.value ?? '') || colon || container)) {
      literals.add(index);
    }

    if (['(', '[', '{'].includes(token.value) && partners.get(index) > index) {
      parents.push(index);
    } else if ([')', ']', '}'].includes(token.value)) {
      parents.pop();
    }
  }

  return [...literals];
}

/**
 * The methods and function-valued properties of the object literals in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const parameterLists = listParameterLists({ functions: findFunctions({ source }) });
  const violations = [];

  for (const open of findObjectLiterals({ code, parameterLists, partners })) {
    const close = partners.get(open) ?? open;
    let start = open + 1;

    while (start < close) {
      let end = start;

      while (end < close && code[end]?.value !== ',') {
        end = ['(', '[', '{'].includes(code[end]?.value ?? '') ? (partners.get(end) ?? end) + 1 : end + 1;
      }

      const colon = code[start]?.value === '[' ? (partners.get(start) ?? start) + 1 : start + 1;
      const property = code[colon]?.value === ':' && startsFunction({ code, partners, start: colon + 1 });

      if (property || findMethodParen({ code, partners, start }) !== -1) {
        violations.push({ label: 'an object literal holds a function; declare the function by name and list it', offset: code[start].start });
      }

      start = end + 1;
    }
  }

  return violations;
}

await runCheck({ inspect });
