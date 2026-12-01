/** Find each bitwise operator: `|`, `&`, `^`, `~`, `<<`, `>>`, `>>>` and their assignment forms. */
import { runCheck } from './lib/index.mjs';

const BITWISE = new Set(['|', '&', '^', '~', '<<', '>>', '>>>', '|=', '&=', '^=', '<<=', '>>=', '>>>=']);

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return source.code
    .filter((token) => token.kind === 'punctuator' && BITWISE.has(token.value))
    .map((token) => ({ label: `\`${token.value}\` is a bitwise operator; use \`||\`, \`&&\` or a named function`, offset: token.start }));
}

await runCheck({ inspect });
