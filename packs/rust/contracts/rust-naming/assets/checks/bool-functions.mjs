/** Find each function that returns `bool` and does not start with a predicate word. */
import { listDeclarations } from './declarations.mjs';
import { runCheck, skipAngles } from './lib/index.mjs';
import { PREDICATES, splitWords } from './words.mjs';

/**
 * The predicate-shaped functions of one source whose name is no predicate.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const declaration of listDeclarations({ source }).filter((found) => found.kind === 'item' && found.itemKind === 'fn' && !found.fixed)) {
    const start = code[declaration.index + 1]?.value === '<' ? skipAngles({ code, index: declaration.index + 1 }) : declaration.index + 1;
    const close = code[start]?.value === '(' ? (partners.get(start) ?? start) : start;
    const returns = code[close + 1]?.value === '->' && code[close + 2]?.value === 'bool' && ['{', 'where', ';'].includes(code[close + 3]?.value ?? '');
    const first = splitWords({ name: declaration.name })[0];

    if (returns && first !== undefined && !PREDICATES.has(first)) {
      violations.push({ label: `\`${declaration.name}\` returns \`bool\`; start its name with a predicate such as \`is_\`, \`has_\`, \`can_\` or \`should_\``, offset: code[declaration.index]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
