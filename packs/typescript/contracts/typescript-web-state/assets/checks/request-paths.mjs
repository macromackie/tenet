/** Find each request path built in place by a template literal or `+` concatenation that starts with `/`. */
import { runCheck } from './lib/index.mjs';

const PATH_START = /^[`'"]\/[\w$:{-]/u;

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) => {
    if ((token.kind !== 'string' && token.kind !== 'template') || !PATH_START.test(token.value)) {
      return [];
    }

    const isTemplateHead = token.kind === 'template' && token.value.endsWith('${');
    const isLeftOperand = code[index + 1]?.value === '+' && code[index - 1]?.value !== '+';

    return isTemplateHead || isLeftOperand
      ? [{ label: 'build the request path in a `*-paths.ts` module and call its function here', offset: token.start }]
      : [];
  });
}

await runCheck({ inspect, skip: (file) => file.endsWith('-paths.ts') });
