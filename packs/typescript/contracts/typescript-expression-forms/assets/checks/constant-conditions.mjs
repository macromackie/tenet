/** Find each `if`, `while`, `do ... while` and `for` condition that is a constant as written. */
import { runCheck } from './lib/index.mjs';
import { splitElements } from './syntax.mjs';

const LITERALS = new Map([['false', false], ['null', false], ['true', true]]);

/**
 * Whether a literal token is truthy or falsy, or undefined when the token is no literal.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean | undefined}
 */
function readTruth({ token }) {
  if (token === undefined) {
    return undefined;
  }

  if (token.kind === 'number') {
    return Number(token.value.replaceAll('_', '')) !== 0;
  }

  if (token.kind === 'string') {
    return token.value.length > 2;
  }

  return token.kind === 'identifier' ? LITERALS.get(token.value) : undefined;
}

/**
 * Tell whether the condition between `start` and `end` of the code is constant as written: one
 * literal, a negated literal, or a `||` or `&&` that a literal decides.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {boolean}
 */
function isConstant({ code, end, partners, start }) {
  if (code[start]?.value === '(' && partners.get(start) === end - 1) {
    return isConstant({ code, end: end - 1, partners, start: start + 1 });
  }

  if (end - start === 1) {
    return readTruth({ token: code[start] }) !== undefined;
  }

  if (code[start]?.value === '!' && end - start === 2) {
    return readTruth({ token: code[start + 1] }) !== undefined;
  }

  const operators = [];

  for (let index = start; index < end; index += 1) {
    const mate = partners.get(index);

    if (mate !== undefined && mate > index) {
      index = mate;
    } else if (code[index]?.kind === 'punctuator' && (code[index]?.value === '||' || code[index]?.value === '&&')) {
      operators.push(index);
    }
  }

  const [operator] = operators;
  const kind = code[operator ?? 0]?.value;

  if (operator === undefined || operators.some((index) => code[index]?.value !== kind)) {
    return false;
  }

  const edges = [start - 1, ...operators, end];

  return edges.slice(1).some((edge, position) => {
    const from = (edges[position] ?? 0) + 1;

    return edge - from === 1 && readTruth({ token: code[from] }) === (kind === '||');
  });
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const open = index + 1;
    const close = partners.get(open);
    const isHead = token.kind === 'identifier' && ['for', 'if', 'while'].includes(token.value) && code[index - 1]?.value !== '.' && code[open]?.value === '(' && close !== undefined;

    if (!isHead) {
      continue;
    }

    const parts = token.value === 'for' ? splitSemicolons({ close, code, open, partners }) : [{ end: close, start: open + 1 }];
    const [part] = token.value === 'for' ? parts.slice(1, 2) : parts;
    const loopTrue = token.value === 'while' && close - open === 2 && code[open + 1]?.value === 'true';

    if (part !== undefined && !loopTrue && isConstant({ code, end: part.end, partners, start: part.start })) {
      violations.push({ label: 'this condition is the same on every run; delete the test or the branch it never takes', offset: code[part.start]?.start ?? token.start });
    }
  }

  return violations;
}

/**
 * The three parts of a `for (init; test; update)` head, as token ranges, or none for other heads.
 * @param {{ close: number, code: readonly import('./lib/tokenize-source.mjs').Token[], open: number, partners: ReadonlyMap<number, number> }} input
 * @returns {readonly { end: number, start: number }[]}
 */
function splitSemicolons({ close, code, open, partners }) {
  const parts = [];
  let from = open + 1;

  for (let index = open + 1; index < close; index += 1) {
    const mate = partners.get(index);

    if (mate !== undefined && mate > index) {
      index = mate;
    } else if (code[index]?.value === ';') {
      parts.push({ end: index, start: from });
      from = index + 1;
    }
  }

  parts.push({ end: close, start: from });

  return parts.length === 3 ? parts : [];
}

await runCheck({ inspect });
