/** Find each error message, the first argument of a `new ...Error(`, that ends with a period. */
import { runCheck } from './lib/index.mjs';

/**
 * Tell whether a token is a string or the closing chunk of a template, and its text ends with a period.
 * @param {import('./lib/tokenize-source.mjs').Token | undefined} token
 * @returns {boolean}
 */
function endsWithPeriod(token) {
  if (token?.kind === 'string') {
    return token.value.slice(1, -1).trimEnd().endsWith('.');
  }

  return token?.kind === 'template' && token.value.endsWith('`') && token.value.slice(0, -1).trimEnd().endsWith('.');
}

/**
 * The error messages in one source that end with a period.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const isError = token.kind === 'identifier' && /Error$/u.test(token.value) && code[index - 1]?.value === 'new' && code[index + 1]?.value === '(';
    const close = partners.get(index + 1);

    if (!isError || close === undefined) {
      continue;
    }

    let end = index + 2;

    while (end < close && code[end].value !== ',') {
      const opens = ['(', '[', '{'].includes(code[end].value) || (code[end].kind === 'template' && code[end].value.endsWith('${'));

      end = opens ? (partners.get(end) ?? end) + 1 : end + 1;
    }

    if (end > index + 2 && endsWithPeriod(code[end - 1])) {
      violations.push({ label: 'an error message does not end with a period; remove it', offset: code[end - 1].start });
    }
  }

  return violations;
}

await runCheck({ inspect });
