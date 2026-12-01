/** Find each function named with `get`, `fetch` or `load`, and each mixed-case name with two capitals in a row. */
import { findFunctions, listDeclaredNames, readFunctionName, runCheck, splitWords } from './lib/index.mjs';

const READ_VERBS = new Set(['fetch', 'get', 'load']);
const DECLARERS = new Set(['const', 'function', 'let', 'var']);
const TWO_CAPITALS = /[A-Z]{2}/u;

/**
 * Tell whether a name is the `fetch` member of an object or class, which a runtime such as a worker
 * calls by that name, rather than a function the project declared.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {boolean}
 */
function isRuntimeMember({ code, token }) {
  const at = code.indexOf(token);

  return token.value === 'fetch' && !DECLARERS.has(code[at - 1]?.value ?? '') && code[at - 1]?.value !== '.';
}

/**
 * The reading verbs and doubled capitals in one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const found of findFunctions({ source })) {
    const name = readFunctionName({ code: source.code, found });
    const [first = ''] = splitWords({ name: name?.token.value ?? '' });

    if (name !== undefined && !name.accessor && !isRuntimeMember({ code: source.code, token: name.token }) && READ_VERBS.has(first) && /^[a-z]/u.test(name.token.value)) {
      violations.push({ label: `\`${name.token.value}\` reads a value, so start it with \`read\` instead of \`${first}\``, offset: name.token.start });
    }
  }

  for (const declared of listDeclaredNames({ source })) {
    if (/[a-z]/u.test(declared.name) && TWO_CAPITALS.test(declared.name)) {
      violations.push({ label: `\`${declared.name}\` holds two capitals in a row; case an acronym as a word, such as \`HttpClient\``, offset: declared.offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
