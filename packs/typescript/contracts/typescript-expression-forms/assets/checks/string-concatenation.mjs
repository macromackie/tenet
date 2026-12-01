/** Find each binary `+` that has a string or template literal as a neighboring operand. */
import { endsOperand } from './syntax.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether a token is the end or the start of a non-empty string or template literal.
 * @param {{ side: 'end' | 'start', token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function isText({ side, token }) {
  if (token?.kind === 'string') {
    return token.value.length > 2;
  }

  if (token?.kind !== 'template') {
    return false;
  }

  return side === 'end' ? token.value.endsWith('`') && token.value !== '``' : token.value.startsWith('`') && token.value !== '``';
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) => {
    const previous = code[index - 1];
    const next = code[index + 1];
    const binary = token.kind === 'punctuator' && token.value === '+' && endsOperand({ token: previous });

    return binary && (isText({ side: 'end', token: previous }) || isText({ side: 'start', token: next }))
      ? [{ label: '`+` joins this text; write a template literal', offset: token.start }]
      : [];
  });
}

await runCheck({ inspect });
