/** Find each comment that numbers or letters a step, such as `# 4.` or `# (g)`. */
import { runCheck } from './lib/index.mjs';

const COPYRIGHT = /^\(c\)\s*\d/iu;
const STEP = /^(?:(?:\d{1,2}[.)]|\(\d{1,2}\)|\([A-Za-z]\)|[a-z][.)])(?:\s|$)|step\s+\d+\b)/iu;

/**
 * Tell whether comment text numbers or letters a step; a `(c) 2024` copyright sign does not.
 * @param {{ text: string }} input
 * @returns {boolean}
 */
function isStep({ text }) {
  return STEP.test(text) && !COPYRIGHT.test(text);
}

/**
 * The step comments of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return source.tokens
    .filter((token) => token.kind === 'comment' && isStep({ text: token.value.replace(/^#+\s*/u, '') }))
    .map((token) => ({ label: 'name the step with a function instead of numbering or lettering it', offset: token.start }));
}

await runCheck({ inspect });
