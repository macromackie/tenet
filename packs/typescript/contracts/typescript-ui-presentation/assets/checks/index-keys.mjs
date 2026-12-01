/** Find each `key` that is built from the index of a `map` callback. */
import { findFunctions, runCheck } from './lib/index.mjs';
import { listOpeningTags } from './jsx-attributes.mjs';

const LIST_METHODS = new Set(['flatMap', 'map']);

/**
 * The index parameter of a `map` or `flatMap` callback, and whether the callback has a record
 * to key by: a first parameter whose name starts with `_` is ignored, so there is no record.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], found: import('./lib/find-functions.mjs').FoundFunction, partners: ReadonlyMap<number, number> }} input
 * @returns {string | undefined}
 */
function readIndexName({ code, found, partners }) {
  let at = found.open - 1;

  if (code[at]?.value === 'function') {
    at -= 1;
  } else if (code[at]?.kind === 'identifier' && code[at - 1]?.value === 'function') {
    at -= 2;
  }

  const isCallback = code[at]?.value === '(' && LIST_METHODS.has(code[at - 1]?.value ?? '') && code[at - 2]?.value === '.';

  if (!isCallback || found.open === found.close) {
    return undefined;
  }

  let comma = found.open + 1;

  while (comma < found.close && code[comma]?.value !== ',') {
    comma = Math.max(comma, partners.get(comma) ?? comma) + 1;
  }

  if (code[comma]?.value !== ',') {
    return undefined;
  }

  const first = code[found.open + 1];
  const index = code[comma + 1];
  const record = first?.kind === 'identifier' && first.value.startsWith('_') ? undefined : first;

  return record !== undefined && index?.kind === 'identifier' && [',', ')'].includes(code[comma + 2]?.value ?? '') ? index.value : undefined;
}

/**
 * Tell whether the expression between the braces at `start` and `end` is only the index: the
 * name itself, `String(name)`, or a template whose only substitution is the name.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], end: number, name: string, start: number }} input
 * @returns {boolean}
 */
function isOnlyIndex({ code, end, name, start }) {
  const inner = code.slice(start + 1, end);
  const names = inner.filter((token) => token.kind === 'identifier');
  const bare = names.length === 1 && names[0]?.value === name && inner.every((token) => token.kind === 'identifier' || ['(', ')', '.'].includes(token.value));
  const template = inner.some((token) => token.kind === 'template') && names.length === 1 && names[0]?.value === name && inner.every((token) => token.kind === 'identifier' || token.kind === 'template');

  return bare || template;
}

/**
 * The `key` attributes of one source that use only a list index.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const callbacks = findFunctions({ source }).flatMap((found) => {
    const name = readIndexName({ code, found, partners });

    return name === undefined ? [] : [{ found, name }];
  });
  const violations = [];

  for (const tag of listOpeningTags({ source })) {
    for (const attribute of tag.attributes.filter((entry) => entry.name === 'key' && entry.kind === 'expression')) {
      const owner = callbacks.find(({ found, name }) => found.body <= attribute.start && attribute.end < found.end && isOnlyIndex({ code, end: attribute.end, name, start: attribute.start }));

      if (owner !== undefined) {
        violations.push({ label: `\`key\` is the list index \`${owner.name}\`; key by a stable identifier of the record`, offset: code[attribute.nameIndex]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
