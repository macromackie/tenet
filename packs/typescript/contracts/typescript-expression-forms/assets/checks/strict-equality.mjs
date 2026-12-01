/** Find each `==` and `!=` comparison. */
import { runCheck } from './lib/index.mjs';

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return source.code
    .filter((token) => token.kind === 'punctuator' && (token.value === '==' || token.value === '!='))
    .map((token) => ({ label: `\`${token.value}\` converts its operands; compare with \`${token.value}=\``, offset: token.start }));
}

await runCheck({ inspect });
