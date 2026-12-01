/** Find each schema constant not named in PascalCase and each `Schema.decode*` call without `onExcessProperty: 'error'`. */
import { readArguments, readEffectNames } from './effect-source.mjs';
import { runCheck } from './lib/index.mjs';

const PASCAL_CASE = /^[A-Z][A-Za-z0-9]*$/u;

/**
 * Tell whether the tokens of a call's arguments set `onExcessProperty`, and to what.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, start: number }} input
 * @returns {'error' | 'other' | 'unset'}
 */
function readExcess({ code, end, start }) {
  const at = code.slice(start, end).findIndex((token) => token.value === 'onExcessProperty');

  if (at === -1) {
    return 'unset';
  }

  return code[start + at + 2]?.value === "'error'" || code[start + at + 2]?.value === '"error"' ? 'error' : 'other';
}

/**
 * The schema constants and decode calls of one source that break the clause.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const names = readEffectNames({ source });

  if (names === undefined) {
    return [];
  }

  const { code, partners } = source;
  const locals = names.get('Schema') ?? new Set();
  const declared = code.flatMap((token, index) => {
    const schema = locals.has(code[index + 2]?.value ?? '') && code[index + 3]?.value === '.' && /^[A-Z]/u.test(code[index + 4]?.value ?? '');
    const bad = token.kind === 'identifier' && code[index - 1]?.value === 'const' && code[index + 1]?.value === '=' && schema && !PASCAL_CASE.test(token.value);

    return bad ? [{ label: `the schema \`${token.value}\` is named like a value; name a schema in PascalCase, such as \`User\``, offset: token.start }] : [];
  });
  const excess = code.some((token, index) => token.value === 'onExcessProperty' && code[index + 2]?.value.slice(1, -1) === 'error');
  const calls = code.flatMap((token, index) => {
    const decode = locals.has(code[index - 2]?.value ?? '') && code[index - 1]?.value === '.' && token.value.startsWith('decode') && code[index + 1]?.value === '(';

    if (!decode) {
      return [];
    }

    const first = partners.get(index + 1) ?? index + 1;
    const second = code[first + 1]?.value === '(' ? (partners.get(first + 1) ?? first + 1) : undefined;
    const states = [readExcess({ code, end: first, start: index + 1 }), second === undefined ? 'unset' : readExcess({ code, end: second, start: first + 1 })];
    const passed = [index + 1, ...(second === undefined ? [] : [first + 1])].flatMap((open) => readArguments({ code, open, partners }).slice(1));
    const opaque = passed.some((range) => code[range.start]?.value !== '{');
    const stored = second === undefined && excess;
    const fine = states.includes('error') || (!states.includes('other') && (opaque || stored));

    return fine ? [] : [{ label: `\`Schema.${token.value}\` does not pass \`onExcessProperty: 'error'\`; pass it so an unexpected field fails at the boundary`, offset: code[index - 2]?.start ?? 0 }];
  });

  return [...declared, ...calls];
}

await runCheck({ inspect });
