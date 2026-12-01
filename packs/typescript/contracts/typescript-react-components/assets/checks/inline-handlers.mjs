/** Find each `on` attribute whose inline value is a block arrow, a `function` expression or a comma sequence. */
import { runCheck } from './lib/index.mjs';
import { listOpeningTags } from './jsx-attributes.mjs';

const HANDLER = /^on[A-Z]/u;

/**
 * Tell whether a `,` sits at the top level of the tokens between `start` and `end`.
 * @param {{ end: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {boolean}
 */
function hasComma({ end, source, start }) {
  const { code, partners } = source;

  for (let at = start + 1; at < end; at += 1) {
    if (partners.has(at) && (partners.get(at) ?? at) > at) {
      at = partners.get(at) ?? at;
    } else if (code[at]?.value === ',') {
      return true;
    }
  }

  return false;
}

/**
 * Why the expression between the braces at `start` and `end` is not a plain expression handler,
 * or an empty string. Only the top level of the expression counts: a function nested in a call
 * is the call's business.
 * @param {{ end: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {string}
 */
function readReason({ end, source, start }) {
  const { code, partners } = source;

  if (hasComma({ end, source, start })) {
    return 'a comma sequence';
  }

  for (let at = start + 1; at < end; at += 1) {
    const value = code[at]?.value ?? '';
    const body = code[at + 1];

    if (partners.has(at) && (partners.get(at) ?? at) > at) {
      at = partners.get(at) ?? at;
    } else if (value === 'function') {
      return 'a `function` expression';
    } else if (value === '=>' && body?.value === '{') {
      return 'an arrow function with a block body';
    } else if (value === '=>' && body?.value === '(' && partners.get(at + 1) === end - 1 && hasComma({ end: end - 1, source, start: at + 1 })) {
      return 'a comma sequence';
    }
  }

  return '';
}

/**
 * The inline handlers of one source that hold more than one expression.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const tag of listOpeningTags({ source })) {
    for (const attribute of tag.attributes.filter((entry) => entry.kind === 'expression' && HANDLER.test(entry.name))) {
      const reason = readReason({ end: attribute.end, source, start: attribute.start });

      if (reason !== '') {
        violations.push({ label: `\`${attribute.name}\` is ${reason}; call a named function in one expression`, offset: source.code[attribute.nameIndex]?.start ?? 0 });
      }
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
