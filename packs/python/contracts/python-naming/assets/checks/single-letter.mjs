/** Find each declared variable, parameter or type parameter that is a single character, and each `_` that is read. */
import { runCheck } from './lib/index.mjs';
import { readDeclarations } from './read-declarations.mjs';

const KINDS = new Set(['parameter', 'type-parameter', 'variable']);

/**
 * The single-character declarations of one source. A `_` is allowed only when the `def` that
 * holds it, or the module, never reads it.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const declarations = readDeclarations({ source }).filter((declaration) => KINDS.has(declaration.kind) && [...declaration.name].length === 1);
  const declared = new Set(declarations.map((declaration) => declaration.offset));

  return declarations
    .filter(({ name, scope }) => {
      if (name !== '_') {
        return true;
      }

      return code.some((token, index) => {
        const isInScope = scope === undefined || (token.line >= scope.line && token.line <= scope.endLine);
        const isKeyword = code[index + 1]?.value === '=' && ['(', ','].includes(code[index - 1]?.value ?? '');

        return token.kind === 'name' && token.value === '_' && isInScope && !declared.has(token.start) && code[index - 1]?.value !== '.' && !isKeyword;
      });
    })
    .map(({ name, offset }) => ({ label: name === '_' ? 'name this value: `_` is allowed only for a value that is never read' : `rename the single-character \`${name}\` to a word that says what it holds`, offset }));
}

await runCheck({ inspect });
