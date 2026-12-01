/** Find each lint suppression comment that names no rule or gives no reason after `--`. */
import { runCheck } from './lib/index.mjs';
import { readLintDirective } from './comment-directives.mjs';

/**
 * The suppressions in one source that lack a rule or a reason.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const token of source.tokens) {
    const directive = readLintDirective({ token });

    if (directive === undefined) {
      continue;
    }

    if (directive.rules === '') {
      violations.push({ label: `\`${directive.keyword}\` names no rule; name the rule it silences`, offset: token.start });
    } else if (directive.reason === '') {
      violations.push({ label: `\`${directive.keyword} ${directive.rules}\` gives no reason; add one after \` -- \``, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
