/** Find each boolean variable, parameter or field whose name has no predicate or option prefix. */
import { runCheck, splitWords } from './lib/index.mjs';
import { OPTION_PREFIXES, PREDICATE_PREFIXES } from './name-words.mjs';

/** Boolean attributes of markup elements, which a component prop forwards under the same name. */
const ATTRIBUTES = new Set(['autofocus', 'autoplay', 'checked', 'controls', 'defaultchecked', 'disabled', 'hidden', 'inert', 'loop', 'multiple', 'muted', 'open', 'readonly', 'required', 'selected']);
const ENDS_TYPE = new Set([')', ',', ';', '=', '}']);

/**
 * Tell whether a boolean name starts with a listed prefix or is a markup attribute.
 * @param {{ name: string }} input
 * @returns {boolean}
 */
function isPrefixed({ name }) {
  const [first = ''] = splitWords({ name });

  return PREDICATE_PREFIXES.has(first) || OPTION_PREFIXES.has(first) || ATTRIBUTES.has(name.toLowerCase());
}

/**
 * The name tokens that `boolean` annotates and the variables that `true` or `false` initializes.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function findBooleans({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const names = [];

  for (const [index, token] of tokens.entries()) {
    const colon = tokens[index + 1]?.value === '?' ? index + 2 : index + 1;
    const annotated = tokens[colon]?.value === ':' && tokens[colon + 1]?.value === 'boolean';
    const ended = ENDS_TYPE.has(tokens[colon + 2]?.value ?? ';') || source.text.slice(tokens[colon + 1]?.end, tokens[colon + 2]?.start).includes('\n');
    const declared = ['const', 'let', 'var'].includes(tokens[index - 1]?.value ?? '') && tokens[index + 1]?.value === '=';
    const literal = declared && ['false', 'true'].includes(tokens[index + 2]?.value ?? '') && !['.', '&&', '||', '?', '??'].includes(tokens[index + 3]?.value ?? '');

    if (token.kind === 'identifier' && tokens[index - 1]?.value !== '.' && ((annotated && ended) || literal)) {
      names.push(token);
    }
  }

  return names;
}

/**
 * The boolean names in one source without a prefix.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return findBooleans({ source })
    .filter((token) => !isPrefixed({ name: token.value }))
    .map((token) => ({ label: `the boolean \`${token.value}\` has no predicate or option prefix, such as \`is\`, \`has\` or \`include\``, offset: token.start }));
}

await runCheck({ inspect });
