/** Find each error message string that ends with a period. */
import { findAttributes, findItems, findTestSpans, isInSpans, isTestPath, runCheck } from './lib/index.mjs';

const MESSAGE_MACROS = new Set(['anyhow', 'bail', 'eyre']);
const RAW_STRING = /^r(?<hashes>#*)"(?<body>.*)"\k<hashes>$/su;

/**
 * The text of a plain or raw string literal token, or undefined for other strings.
 * @param {{ value: string }} token
 * @returns {string | undefined}
 */
function readLiteral({ value }) {
  if (value.startsWith('"')) {
    return value.slice(1, -1).replace(/\\\r?\n\s*$/u, '');
  }

  return RAW_STRING.exec(value)?.groups?.body;
}

/**
 * The error messages of one source whose last character is a period.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const messages = [];

  for (const [index, token] of code.entries()) {
    const isMacro = token.kind === 'identifier' && code[index + 1]?.value === '!' && code[index + 2]?.value === '(';
    const inErr = token.value === 'format' && code[index - 2]?.value === 'Err' && code[index - 1]?.value === '(';

    if (isMacro && (MESSAGE_MACROS.has(token.value) || inErr)) {
      messages.push(code[index + 3]);
    }
  }

  for (const attribute of findAttributes({ source })) {
    if (attribute.name === 'error' && code[attribute.open + 2]?.value === '(') {
      messages.push(code[attribute.open + 3]);
    }
  }

  const spans = findTestSpans({ items: findItems({ source }) });

  return messages
    .filter((token) => token?.kind === 'string' && readLiteral(token)?.endsWith('.') === true && !isInSpans({ index: code.indexOf(token), spans }))
    .map((token) => ({ label: 'an error message ends with a period; drop it so that messages chain as `a: b`', offset: token.start }));
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
