/** Find each piece of visible text written in markup: JSX text, or a string literal child. */
import { runCheck } from './lib/index.mjs';

const ENTITY = /&(?:#\d+|#x[\da-f]+|[a-z]+);/giu;
const WORDLIKE = /[\p{L}\p{N}]/u;

/**
 * Tell whether a quoted string or a template without substitutions holds a letter or a digit.
 * @param {{ value: string }} input
 * @returns {boolean}
 */
function hasWords({ value }) {
  return WORDLIKE.test(value.slice(1, -1));
}

/**
 * Tell whether the `{` at `index` opens a child of an element, rather than an attribute value.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], index: number }} input
 * @returns {boolean}
 */
function isChild({ code, index }) {
  const before = code[index - 1];

  return before?.kind === 'jsx-text' || (before?.kind === 'jsx' && before.value === '>') || before?.value === '}';
}

/**
 * The visible text written in the markup of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.kind === 'jsx-text' && WORDLIKE.test(token.value.replaceAll(ENTITY, ''))) {
      violations.push({ label: 'this text is written in the markup; move it to a named constant or a message module', offset: token.start });
    }

    const child = code[index + 1];
    const literal = token.value === '{' && code[index + 2]?.value === '}' && isChild({ code, index });
    const plain = child?.kind === 'string' || (child?.kind === 'template' && child.value.startsWith('`') && child.value.endsWith('`') && child.value.length > 1);

    if (literal && plain && hasWords({ value: child?.value ?? '' })) {
      violations.push({ label: 'this string literal is visible text; move it to a named constant or a message module', offset: child?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !file.endsWith('.tsx') });
