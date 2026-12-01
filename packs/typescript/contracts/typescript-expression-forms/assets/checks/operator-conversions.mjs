/** Find each conversion done by an operator: unary `+`, `* 1`, `- 0`, `/ 1`, `'' +` and `+= ''`. */
import { endsOperand } from './syntax.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether a token is an empty string or template literal.
 * @param {{ token: import('./lib/tokenize-source.mjs').Token | undefined }} input
 * @returns {boolean}
 */
function isEmptyText({ token }) {
  return (token?.kind === 'string' && token.value.length === 2) || (token?.kind === 'template' && token.value === '``');
}

/**
 * The finding label for the operator at `index`, or undefined when it converts nothing.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number }} input
 * @returns {string | undefined}
 */
function readConversion({ code, index }) {
  const token = code[index];
  const previous = code[index - 1];
  const next = code[index + 1];
  const binary = endsOperand({ token: previous });

  if (token?.kind !== 'punctuator') {
    return;
  }

  const operand = ['identifier', 'string', 'template'].includes(next?.kind ?? '') || next?.value === '(';

  if (token.value === '+' && !binary && operand) {
    return 'unary `+` converts silently; call `Number(value)`';
  }

  if (token.value === '+' && binary && (isEmptyText({ token: previous }) || isEmptyText({ token: next }))) {
    return 'adding an empty string converts silently; call `String(value)`';
  }

  if (token.value === '+=' && isEmptyText({ token: next })) {
    return 'appending an empty string converts silently; assign `String(value)`';
  }

  const identity = (token.value === '*' && (next?.value === '1' || previous?.value === '1')) || ((token.value === '-' || token.value === '+') && binary && next?.value === '0') || (token.value === '/' && next?.value === '1');

  return identity && binary ? 'arithmetic with an identity operand converts silently; call `Number(value)`' : undefined;
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;

  return code.flatMap((token, index) => {
    const label = readConversion({ code, index });

    return label === undefined ? [] : [{ label, offset: token.start }];
  });
}

await runCheck({ inspect });
