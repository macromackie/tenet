/** Find each write of a token, secret or credential to `localStorage` or `sessionStorage`. */
import { runCheck } from './lib/index.mjs';

const STORAGES = new Set(['localStorage', 'sessionStorage']);
const SECRET = /token|secret|credential|password|jwt/iu;

/**
 * The text of the code tokens from `start` to `end`, inclusive, joined by spaces.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, start: number }} input
 * @returns {string}
 */
function readText({ code, end, start }) {
  return code.slice(start, end + 1).map((token) => token.value).join(' ');
}

/**
 * The storage writes in one source whose key or value names a secret: `setItem(key, value)`,
 * and assignments such as `localStorage.token = value` or `localStorage['token'] = value`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (!STORAGES.has(token.value) || token.kind !== 'identifier') {
      continue;
    }

    const isCall = code[index + 1]?.value === '.' && code[index + 2]?.value === 'setItem' && code[index + 3]?.value === '(';
    const target = code[index + 1]?.value === '[' ? (partners.get(index + 1) ?? index + 1) : index + 2;
    const isAssignment = !isCall && code[target + 1]?.value === '=';
    const end = isCall ? (partners.get(index + 3) ?? index + 3) : target + 1;
    let written = '';

    if (isCall) {
      written = readText({ code, end, start: index + 4 });
    } else if (isAssignment) {
      written = `${readText({ code, end: target, start: index + 1 })} ${readText({ code, end: target + 3, start: target + 2 })}`;
    }

    if (SECRET.test(written)) {
      violations.push({ label: `script can read \`${token.value}\`, so it never holds a token; keep the session in an \`HttpOnly\` cookie`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
