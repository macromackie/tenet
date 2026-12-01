/** Find each `let` binding that no assignment in its file changes. */
import { runCheck } from './lib/index.mjs';
import { listDeclarations } from './declarators.mjs';

const ASSIGNMENTS = new Set(['=', '+=', '-=', '*=', '/=', '%=', '**=', '<<=', '>>=', '>>>=', '&=', '|=', '^=', '&&=', '||=', '??=']);
const DECLARING = new Set(['const', 'let', 'var']);
const KEYWORDS = new Set(['await', 'case', 'delete', 'do', 'else', 'in', 'instanceof', 'new', 'of', 'return', 'throw', 'typeof', 'void', 'yield']);

/**
 * The names that some token of the source assigns to, in any scope, so a shadowing name counts
 * too. Declaring a name with its first value is not an assignment.
 * @param {{ declared: ReadonlySet<number>, source: import('./lib/read-source.mjs').Source }} input
 * @returns {ReadonlySet<string>}
 */
function listAssigned({ declared, source }) {
  const { code, partners } = source;
  const assigned = new Set();

  for (const [index, token] of code.entries()) {
    const before = code[index - 1];
    const after = code[index + 1];
    const isName = token.kind === 'identifier' && !declared.has(index) && !['.', '?.'].includes(before?.value ?? '');
    const isLoopTarget = before?.value === '(' && ['of', 'in'].includes(after?.value ?? '') && ['for', 'await'].includes(code[index - 2]?.value ?? '');

    if (isName && (ASSIGNMENTS.has(after?.value ?? '') || ['++', '--'].includes(after?.value ?? '') || ['++', '--'].includes(before?.value ?? '') || isLoopTarget)) {
      assigned.add(token.value);
    }

    const close = partners.get(index);
    const isPattern = (token.value === '[' || token.value === '{') && close !== undefined && close > index && code[close + 1]?.value === '=';
    const isExpressionEnd = before !== undefined && ((before.kind === 'identifier' && !KEYWORDS.has(before.value) && !DECLARING.has(before.value)) || [')', ']'].includes(before.value));

    if (isPattern && !isExpressionEnd && !DECLARING.has(before?.value ?? '')) {
      for (const inner of code.slice(index + 1, close).filter((entry) => entry.kind === 'identifier')) {
        assigned.add(inner.value);
      }
    }
  }

  return assigned;
}

/**
 * The `let` bindings in one source that are never reassigned.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const declarations = listDeclarations({ source });
  const declared = new Set(declarations.flatMap((declaration) => declaration.declarators.flatMap((declarator) => declarator.names)));
  const assigned = listAssigned({ declared, source });
  const violations = [];

  for (const { declarators, keyword } of declarations.filter((declaration) => code[declaration.keyword]?.value === 'let')) {
    for (const { init, iterates, names } of declarators) {
      if ((init !== undefined || iterates) && names.length > 0 && names.every((name) => !assigned.has(code[name]?.value ?? ''))) {
        violations.push({ label: `\`${code[names[0] ?? keyword]?.value}\` is never reassigned; declare it with \`const\``, offset: code[names[0] ?? keyword]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect });
