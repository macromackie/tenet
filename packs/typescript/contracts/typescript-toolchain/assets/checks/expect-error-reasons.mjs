/** Find each `@ts-expect-error` directive with no reason after it. */
import { runCheck } from './lib/index.mjs';
import { readCommentBody } from './comment-directives.mjs';

const DIRECTIVE = /^@ts-expect-error(?=\s|$|:|-)/u;

/**
 * The bare `@ts-expect-error` comments in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const token of source.tokens) {
    const body = token.kind === 'comment' ? readCommentBody({ token }) : '';
    const directive = DIRECTIVE.exec(body)?.[0];

    if (directive !== undefined && body.slice(directive.length).replace(/^[\s:-]+/u, '') === '') {
      violations.push({ label: '`@ts-expect-error` gives no reason; say which error is expected and why', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
