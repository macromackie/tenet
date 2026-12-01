/** Find each boolean field, binding, parameter or constant whose name does not start with a predicate or option word. */
import { listDeclarations, readType } from './declarations.mjs';
import { runCheck } from './lib/index.mjs';
import { BOOLEAN_FIRST_WORDS, splitWords } from './words.mjs';

/**
 * The boolean names of one source that read badly. A binding whose name starts with `_`, such as `let _added: bool`,
 * holds a value that is never read, so no condition reads it.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const declaration of listDeclarations({ source })) {
    const typed = readType({ code, declaration, wrappers: new Set() });
    const literal = declaration.init === undefined ? [] : code.slice(declaration.init[0], declaration.init[1]);
    const named = declaration.kind !== 'item' || declaration.itemKind === 'const' || declaration.itemKind === 'static';
    const boolean = (typed.length === 1 && typed[0]?.value === 'bool') || (literal.length === 1 && ['false', 'true'].includes(literal[0]?.value ?? ''));
    const first = splitWords({ name: declaration.name })[0];
    const isDiscarded = declaration.kind === 'binding' && declaration.name.startsWith('_');

    if (named && boolean && !isDiscarded && first !== undefined && !BOOLEAN_FIRST_WORDS.has(first)) {
      violations.push({ label: `the boolean \`${declaration.name}\` does not start with a predicate or option word such as \`is_\`, \`has_\`, \`can_\` or \`include_\``, offset: code[declaration.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
