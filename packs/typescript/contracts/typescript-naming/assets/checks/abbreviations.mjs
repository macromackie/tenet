/** Find each declared name that holds a listed abbreviation as one of its words. */
import { listDeclaredNames, runCheck, splitWords } from './lib/index.mjs';

/** Abbreviations and the word each stands for. */
const ABBREVIATIONS = new Map([
  ['arg', 'argument'], ['args', 'arguments'], ['arr', 'array'], ['btn', 'button'], ['buf', 'buffer'], ['cb', 'callback'],
  ['cfg', 'config'], ['cnt', 'count'], ['conf', 'config'], ['ctx', 'context'], ['cur', 'current'], ['curr', 'current'],
  ['dir', 'directory'], ['dst', 'destination'], ['el', 'element'], ['elem', 'element'], ['err', 'error'], ['evt', 'event'],
  ['fn', 'function'], ['idx', 'index'], ['impl', 'implementation'], ['len', 'length'], ['mgr', 'manager'], ['msg', 'message'],
  ['num', 'number'], ['obj', 'object'], ['param', 'parameter'], ['params', 'parameters'], ['prev', 'previous'], ['ptr', 'pointer'],
  ['req', 'request'], ['res', 'response'], ['resp', 'response'], ['src', 'source'], ['str', 'string'], ['svc', 'service'],
  ['tmp', 'temporary'], ['val', 'value'],
]);

/**
 * Tell whether the binding at `index` is a shorthand in an object pattern, such as `dir` in
 * `const { dir } = options`. It keeps the name of the field it reads, so the field's declaration
 * is the one judged.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number, openers: ReadonlyMap<number, number> }} input
 * @returns {boolean}
 */
function isShorthand({ code, index, openers }) {
  const isEntry = ['{', ','].includes(code[index - 1]?.value ?? '') && [',', '}', '='].includes(code[index + 1]?.value ?? '');
  let at = index - 1;

  while (at >= 0 && !['{', '[', '('].includes(code[at]?.value ?? '')) {
    at = (openers.get(at) ?? at) - 1;
  }

  return isEntry && code[at]?.value === '{';
}

/**
 * The fields that the types of one source declare, such as `dir` in `type View = { dir: string }`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly { name: string, offset: number }[]}
 */
function listFields({ source }) {
  const all = source.tokens.filter((token) => token.kind !== 'comment');
  const fields = [];

  for (const [index, token] of all.entries()) {
    const colon = all[index + 1]?.value === '?' ? index + 2 : index + 1;
    const opens = ['{', ';', ',', 'readonly'].includes(all[index - 1]?.value ?? '');

    if (token.blank === true && token.kind === 'identifier' && opens && all[colon]?.value === ':') {
      fields.push({ name: token.value, offset: token.start });
    }
  }

  return fields;
}

/**
 * The declared names and fields in one source that hold an abbreviation.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const indexes = new Map(code.map((token, index) => [token.start, index]));
  const openers = new Map([...partners].filter(([open, close]) => close > open).map(([open, close]) => [close, open]));
  const declared = listDeclaredNames({ source }).filter((entry) => !isShorthand({ code, index: indexes.get(entry.offset) ?? -1, openers }));
  const violations = [];

  for (const entry of [...declared, ...listFields({ source })].toSorted((left, right) => left.offset - right.offset)) {
    const word = splitWords({ name: entry.name }).find((part) => ABBREVIATIONS.has(part));

    if (word !== undefined) {
      violations.push({ label: `\`${entry.name}\` abbreviates \`${ABBREVIATIONS.get(word)}\` as \`${word}\`; spell the word`, offset: entry.offset });
    }
  }

  return violations;
}

await runCheck({ inspect });
