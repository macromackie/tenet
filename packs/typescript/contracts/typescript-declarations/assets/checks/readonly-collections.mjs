/** Find each module-level `Set` or `Map` constant without a read-only type, and each literal wrapped in `Object.freeze`. */
import { runCheck } from './lib/index.mjs';
import { endsExpression, isLeftOut, listModuleConstants } from './module-constants.mjs';

const READONLY_TYPES = new Map([['Map', 'ReadonlyMap'], ['Set', 'ReadonlySet']]);

/**
 * The module state and frozen literals of one source that break the clause.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { all, constants, partners } = listModuleConstants({ source });
  const violations = [];

  for (const { annotation, init, name } of constants) {
    const collection = all[init + 1]?.value ?? '';
    let open = init + 2;

    while (all[open]?.blank === true) {
      open += 1;
    }

    const close = partners.get(open);
    const isNew = all[init]?.value === 'new' && READONLY_TYPES.has(collection) && all[open]?.value === '(' && close !== undefined && endsExpression({ all, close, text: source.text });
    const wanted = READONLY_TYPES.get(collection);

    if (isNew && !annotation.some((token) => token.value === wanted)) {
      violations.push({ label: `\`${name.value}\` is a mutable \`${collection}\`; annotate it \`${wanted}<...>\``, offset: name.start });
    }
  }

  for (const [index, token] of all.entries()) {
    const isFreeze = token.value === 'freeze' && all[index - 1]?.value === '.' && all[index - 2]?.value === 'Object' && all[index + 1]?.value === '(';

    if (isFreeze && ['{', '['].includes(all[index + 2]?.value ?? '')) {
      violations.push({ label: '`Object.freeze` is shallow and runs at run time; end the literal with `as const` instead', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isLeftOut({ file }) });
