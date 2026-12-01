/** Find each `allow` or `expect` attribute that names no lint or gives no `reason`. */
import { listLintAttributes } from './lint-attributes.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The lint attributes of one source that lack a lint or a reason.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const { arguments: parts, level, offset } of listLintAttributes({ source })) {
    const named = parts.some((part) => part[0]?.kind === 'identifier' && part[1]?.value !== '=');
    const reason = parts.some((part) => part[0]?.value === 'reason' && part[1]?.value === '=' && part[2]?.kind === 'string' && part[2].value.length > 2);

    if (!named || !reason) {
      violations.push({ label: `\`#[${level}]\` must name its lint and give \`reason = "…"\``, offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
