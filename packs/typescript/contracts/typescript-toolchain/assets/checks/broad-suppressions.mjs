/** Find each suppression comment that silences the rest of a file or every rule. */
import { runCheck } from './lib/index.mjs';
import { readCommentBody, readLintDirective } from './comment-directives.mjs';

const LINE_FORMS = new Set(['eslint-disable-line', 'eslint-disable-next-line', 'oxlint-disable-line', 'oxlint-disable-next-line']);
const NO_CHECK = /^@ts-nocheck(?=\s|$)/u;

/**
 * The suppressions in one source that reach past one line or silence every rule.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const token of source.tokens) {
    if (token.kind !== 'comment') {
      continue;
    }

    const directive = readLintDirective({ token });

    if (NO_CHECK.test(readCommentBody({ token }))) {
      violations.push({ label: '`@ts-nocheck` turns type checking off for the whole file; fix or mark the one line instead', offset: token.start });
    } else if (directive !== undefined && !LINE_FORMS.has(directive.keyword)) {
      violations.push({ label: `\`${directive.keyword}\` silences the rest of the file; use \`${directive.keyword}-next-line\` with one rule`, offset: token.start });
    } else if (directive !== undefined && directive.rules === '') {
      violations.push({ label: `\`${directive.keyword}\` silences every rule on its line; name the one rule`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
