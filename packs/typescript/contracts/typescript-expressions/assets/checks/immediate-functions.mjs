/** Find each function expression that is called where it is written. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { isCallParen, listParameterLists } from './call-parens.mjs';

const BEFORE_GROUP = new Set(['await', 'case', 'delete', 'in', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);

/**
 * The index after the function expression that starts at `start`, or -1 when none starts there.
 * An arrow with an expression body ends where its group ends.
 * @param {{ close: number, code: readonly import('./lib/tokenize-source.mjs').Token[], partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {{ block: boolean, end: number }}
 */
function readFunctionEnd({ close, code, partners, start }) {
  const at = code[start]?.value === 'async' ? start + 1 : start;

  if (code[at]?.value === 'function') {
    const open = code.findIndex((token, index) => index > at && token.value === '(');
    const body = (partners.get(open) ?? open) + 1;

    return code[body]?.value === '{' ? { block: true, end: (partners.get(body) ?? body) + 1 } : { block: true, end: -1 };
  }

  const parameters = code[at]?.value === '(' ? (partners.get(at) ?? at) : at;

  if (code[parameters + 1]?.value !== '=>' || (code[at]?.kind !== 'identifier' && code[at]?.value !== '(')) {
    return { block: false, end: -1 };
  }

  const body = parameters + 2;

  return code[body]?.value === '{' && partners.get(body) === close - 1 ? { block: true, end: close } : { block: false, end: close };
}

/**
 * The groups of one source whose function expression is called where it is written.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const parameterLists = listParameterLists({ functions: findFunctions({ source }) });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const close = partners.get(index);
    const previous = code[index - 1];
    const groups = token.value === '(' && close !== undefined && close > index && !parameterLists.has(index) && !isCallParen({ code, index, parameterLists });
    const standalone = previous === undefined || previous.kind === 'punctuator' || BEFORE_GROUP.has(previous.value);

    if (!groups || !standalone || code[close + 1]?.value === '=>') {
      continue;
    }

    const { block, end } = readFunctionEnd({ close, code, partners, start: index + 1 });
    const calledAfter = end === close && code[close + 1]?.value === '(';
    const calledInside = block && end !== close && end !== -1 && code[end]?.value === '(' && partners.get(end) === close - 1;

    if (calledAfter || calledInside) {
      violations.push({ label: 'an immediately invoked function is a block that needs a name; declare the function and call it', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
