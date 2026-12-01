/** Find each class member that uses an access keyword, and each field that is not `readonly` with a `#` name. */
import { breaksStatement, runCheck } from './lib/index.mjs';
import { listClasses } from './class-heads.mjs';

const ACCESS = new Set(['private', 'protected', 'public']);
const PREFIXES = new Set(['accessor', 'async', 'declare', 'get', 'set', 'static']);
const NAME_ENDS = new Set(['(', ')', ',', ':', ';', '=', '}']);

/**
 * The members of one class body that break the clause.
 * @param {{ close: number, open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspectBody({ close, open, source }) {
  const { code, partners, text, tokens } = source;
  const violations = [];
  let previousEnd = code[open]?.end ?? 0;
  let at = open + 1;

  while (at < close) {
    while (code[at]?.value === '@') {
      at += 2;

      while (code[at]?.value === '.') {
        at += 2;
      }

      at = code[at]?.value === '(' ? (partners.get(at) ?? at) + 1 : at;
    }

    if (code[at]?.value === ';') {
      at += 1;
      continue;
    }

    while (PREFIXES.has(code[at]?.value ?? '') && !NAME_ENDS.has(code[at + 1]?.value ?? '')) {
      at += 1;
    }

    if (code[at]?.value === '{') {
      previousEnd = code[partners.get(at) ?? at]?.end ?? previousEnd;
      at = (partners.get(at) ?? at) + 1;
      continue;
    }

    at += code[at]?.value === '*' ? 1 : 0;

    const name = code[at];
    const nameEnd = name?.value === '[' ? (partners.get(at) ?? at) : at;
    const isMethod = code[nameEnd + 1]?.value === '(';
    const blanks = tokens.filter((token) => token.blank && token.kind === 'identifier' && token.start >= previousEnd && token.start < (name?.start ?? 0));

    for (const word of blanks.filter((token) => ACCESS.has(token.value))) {
      violations.push({ label: `\`${word.value}\` is not used; make the member a \`#\` name${isMethod ? '' : ' and `readonly`'}`, offset: word.start });
    }

    const isHashed = name?.value.startsWith('#') ?? false;
    const isReadonly = blanks.some((token) => token.value === 'readonly');

    if (!isMethod && !blanks.some((token) => ACCESS.has(token.value)) && !(isHashed && isReadonly)) {
      violations.push({ label: `field \`${name?.value}\` is not \`readonly\` with a \`#\` name; declare \`readonly #name\``, offset: name?.start ?? 0 });
    }

    if (isMethod) {
      const body = partners.get(nameEnd + 1) ?? nameEnd;

      at = code[body + 1]?.value === '{' ? (partners.get(body + 1) ?? body) + 1 : body + 1;
    } else {
      at = nameEnd + 1;

      while (at < close && code[at]?.value !== ';' && !breaksStatement({ next: code[at], previous: code[at - 1], text })) {
        const mate = partners.get(at);

        at = mate !== undefined && mate > at ? mate + 1 : at + 1;
      }
    }

    previousEnd = code[at - 1]?.end ?? previousEnd;
  }

  return violations;
}

/**
 * The class members in one source that break the clause.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return listClasses({ source }).flatMap(({ close, open }) => inspectBody({ close, open, source }));
}

await runCheck({ inspect });
