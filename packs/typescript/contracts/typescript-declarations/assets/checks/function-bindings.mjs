/** Find each variable that holds a function expression or arrow function and has no type annotation. */
import { runCheck } from './lib/index.mjs';
import { listDeclarations } from './declarators.mjs';

/**
 * Tell whether the initializer at `start` is a function expression or an arrow function.
 * @param {{ source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {boolean}
 */
function isFunctionInit({ source, start }) {
  const { code, partners } = source;
  const at = code[start]?.value === 'async' && code[start + 1]?.value !== '=>' ? start + 1 : start;
  const token = code[at];
  const close = partners.get(at);

  return (
    (token?.value === 'function' && token.kind === 'identifier') ||
    (token?.value === '(' && close !== undefined && code[close + 1]?.value === '=>') ||
    (token?.kind === 'identifier' && code[at + 1]?.value === '=>')
  );
}

/**
 * Tell whether an arrow function reads `this`. A function declaration would lose that `this`, so
 * such an arrow stays an arrow.
 * @param {{ init: { end: number, start: number }, source: import('./lib/read-source.mjs').Source }} input
 * @returns {boolean}
 */
function readsThis({ init, source }) {
  const { code } = source;
  const isArrow = code[init.start]?.value !== 'function' && code[init.start + 1]?.value !== 'function';

  return isArrow && code.slice(init.start, init.end).some((token) => token.value === 'this' && token.kind === 'identifier');
}

/**
 * The variables in one source that hold an unannotated function.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, tokens } = source;
  const violations = [];

  for (const { declarators } of listDeclarations({ source })) {
    for (const { init, names, start } of declarators) {
      const name = code[start];
      const equals = code[start + 1];
      const isAnnotated = name !== undefined && equals !== undefined && tokens.some((token) => token.blank && token.start >= name.end && token.start < equals.start);

      if (init !== undefined && names.length === 1 && names[0] === start && !isAnnotated && isFunctionInit({ source, start: init.start }) && !readsThis({ init, source })) {
        violations.push({ label: `\`${name?.value}\` holds a function without a type; write a function declaration or annotate the constant with a function type`, offset: name?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
