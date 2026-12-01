/** Find each `.replace(` whose pattern is a regular expression with the `g` flag. */
import { runCheck } from './lib/index.mjs';
import { splitElements } from './syntax.mjs';

/**
 * The names bound to a global regular expression literal, such as `const spaces = /\s/gv`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {ReadonlySet<string>}
 */
function listGlobalNames({ code }) {
  const names = new Set();

  for (const [index, token] of code.entries()) {
    const value = code[index + 2];

    if (token.kind === 'identifier' && code[index + 1]?.value === '=' && value?.kind === 'regex' && isGlobal({ token: value })) {
      names.add(token.value);
    }
  }

  return names;
}

/**
 * @param {{ token: import('./lib/tokenize-source.mjs').Token }} input
 * @returns {boolean}
 */
function isGlobal({ token }) {
  return token.value.slice(token.value.lastIndexOf('/') + 1).includes('g');
}

/**
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const globals = listGlobalNames({ code });
  const violations = [];

  for (const [index, token] of code.entries()) {
    const close = partners.get(index + 1);

    if (token.value !== 'replace' || code[index - 1]?.value !== '.' || code[index + 1]?.value !== '(' || close === undefined) {
      continue;
    }

    const pattern = splitElements({ code, end: close, partners, start: index + 2 })[0];
    const first = pattern === undefined ? undefined : code[pattern.start];
    const single = pattern !== undefined && pattern.end - pattern.start === 1;
    const literal = single && first?.kind === 'regex' && isGlobal({ token: first });
    const named = single && first?.kind === 'identifier' && globals.has(first.value);
    const built = first?.value === 'new' && code[pattern?.start + 1]?.value === 'RegExp' && code[pattern.end - 3]?.value === ',' && code[pattern.end - 2]?.kind === 'string' && code[pattern.end - 2]?.value.includes('g');

    if (literal || named || built) {
      violations.push({ label: '`replace` with a `g` pattern replaces every match; call `replaceAll`', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect });
