/** Find each `eval`, `new Function` and `setTimeout` or `setInterval` with a string to run. */
import { runCheck } from './lib/index.mjs';

const GLOBAL_OBJECTS = new Set(['global', 'globalThis', 'self', 'window']);
const TIMERS = new Set(['setInterval', 'setTimeout']);

/**
 * Tell whether the identifier at `index` is the global of that name and not a member, a method
 * declaration or a property of another object.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function isGlobalReference({ code, index, partners }) {
  const previous = code[index - 1];

  if (previous?.value === 'function' || previous?.value === '?.' || code[index].kind !== 'identifier') {
    return false;
  }

  if (previous?.value === '.') {
    return GLOBAL_OBJECTS.has(code[index - 2]?.value ?? '');
  }

  const close = partners.get(index + 1);

  return !(code[index + 1]?.value === '(' && close !== undefined && code[close + 1]?.value === '{');
}

/**
 * The dynamic code in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (!isGlobalReference({ code, index, partners })) {
      continue;
    }

    const next = code[index + 1];
    const first = code[index + 2];

    if (token.value === 'eval' && (next?.value === '(' || (code[index - 1]?.value === ',' && next?.value === ')'))) {
      violations.push({ label: '`eval` runs a string as code; call a function or parse the data', offset: token.start });
    }

    if (token.value === 'Function' && next?.value === '(' && code[index - 1]?.value !== 'class') {
      violations.push({ label: '`Function` builds code from strings; write the function out', offset: token.start });
    }

    if (TIMERS.has(token.value) && next?.value === '(' && (first?.kind === 'string' || first?.kind === 'template')) {
      violations.push({ label: `\`${token.value}\` with a string runs it as code; pass a function`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
