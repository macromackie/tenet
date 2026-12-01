/** Find each `@ts-ignore` or `@ts-nocheck` directive comment. */
import { runCheck } from './lib/index.mjs';

const DIRECTIVE = /^\/[/*][\s*]*@ts-(?<name>ignore|nocheck)\b/u;

/**
 * The directives that silence the compiler in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const token of source.tokens) {
    const match = token.kind === 'comment' ? DIRECTIVE.exec(token.value) : null;

    if (match !== null) {
      violations.push({ label: `\`@ts-${match.groups?.name ?? ''}\` hides compiler errors; fix the type or use \`@ts-expect-error\` with a reason`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
