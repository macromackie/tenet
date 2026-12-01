/** Find each `toLocale…String()` and `Intl` formatter that takes no locale. */
import { runCheck } from './lib/index.mjs';

const METHODS = new Set(['toLocaleDateString', 'toLocaleString', 'toLocaleTimeString']);
const IGNORED = new Set(['undefined']);

/**
 * Tell whether the argument list that opens at `open` passes no locale: it is empty or starts with `undefined`.
 * @param {{ close: number | undefined, code: readonly import('./lib/tokenize-source.mjs').Token[], open: number }} input
 * @returns {boolean}
 */
function lacksLocale({ close, code, open }) {
  return close === open + 1 || (IGNORED.has(code[open + 1]?.value ?? '') && [',', ')'].includes(code[open + 2]?.value ?? ''));
}

/**
 * The calls of one source that format with the machine's locale.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    const open = index + 1;
    const close = partners.get(open);
    const method = METHODS.has(token.value) && ['.', '?.'].includes(code[index - 1]?.value ?? '');
    const factory = token.value === 'Intl' && code[index + 1]?.value === '.' && /^[A-Z]\w*Format$/u.test(code[index + 2]?.value ?? '');
    const factoryOpen = index + 3;
    const resolved = code[(partners.get(factoryOpen) ?? factoryOpen) + 1]?.value === '.' && code[(partners.get(factoryOpen) ?? factoryOpen) + 2]?.value === 'resolvedOptions';

    if (method && code[open]?.value === '(' && lacksLocale({ close, code, open })) {
      violations.push({ label: `\`${token.value}\` without a locale uses the machine's locale; pass the locale and time zone in`, offset: token.start });
    }

    if (factory && code[factoryOpen]?.value === '(' && lacksLocale({ close: partners.get(factoryOpen), code, open: factoryOpen }) && !resolved) {
      violations.push({ label: `\`Intl.${code[index + 2]?.value}\` without a locale uses the machine's locale; pass the locale and time zone in`, offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
