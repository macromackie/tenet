/** Find each module-level object or array literal that does not end with `as const`, or whose constant has a type annotation. */
import { runCheck } from './lib/index.mjs';
import { endsExpression, isLeftOut, listModuleConstants } from './module-constants.mjs';

/**
 * The module-level literals of one source that break the clause.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { all, constants, partners } = listModuleConstants({ source });
  const violations = [];

  for (const { annotation, init, name } of constants) {
    const open = all[init];
    const close = partners.get(init);

    if ((open?.value !== '{' && open?.value !== '[') || open.blank || close === undefined || !endsExpression({ all, close, text: source.text })) {
      continue;
    }

    const isConst = all[close + 1]?.value === 'as' && all[close + 2]?.value === 'const';

    if (annotation.length > 0) {
      violations.push({ label: `\`${name.value}\` has a type annotation, which widens its literal; drop it and end the literal with \`as const\``, offset: name.start });
    } else if (!isConst) {
      violations.push({ label: `the literal of \`${name.value}\` does not end with \`as const\``, offset: open.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => isLeftOut({ file }) });
