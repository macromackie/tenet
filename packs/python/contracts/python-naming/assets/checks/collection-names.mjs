/** Find each name that holds a `dict`, `set` or `frozenset` and does not end with a plural noun. */
import { runCheck } from './lib/index.mjs';
import { readDeclarations } from './read-declarations.mjs';
import { isDunder, splitWords } from './split-words.mjs';

const KINDS = new Set(['field', 'parameter', 'variable']);
const TYPES = new Set([
  'AbstractSet', 'ChainMap', 'Counter', 'DefaultDict', 'Dict', 'FrozenSet', 'Mapping', 'MutableMapping', 'MutableSet', 'OrderedDict', 'Set', 'defaultdict', 'dict', 'frozenset',
  'set',
]);
const RECORD_TYPES = new Set(['Dict', 'Mapping', 'MutableMapping', 'dict']);
const RECORD_VALUES = new Set(['Any', 'object']);
const QUALIFIERS = new Set(['abc', 'collections', 'typing']);
const CONSTRUCTORS = new Set(['ChainMap', 'Counter', 'OrderedDict', 'defaultdict', 'frozenset', 'set']);
const OPENERS = new Set(['(', '[', '{']);
const CLOSERS = new Set([')', ']', '}']);
const PLURALS = new Set(['children', 'criteria', 'feet', 'geese', 'indices', 'men', 'mice', 'people', 'phenomena', 'teeth', 'women']);
const SINGULARS = new Set(['alias', 'atlas', 'bias', 'bus', 'canvas', 'gas', 'lens', 'news', 'series', 'species', 'status']);

/**
 * Tell whether a word is a plural noun.
 * @param {{ word: string }} input
 * @returns {boolean}
 */
function isPlural({ word }) {
  const isRegular = word.length > 2 && word.endsWith('s') && !['ss', 'us', 'is'].some((ending) => word.endsWith(ending)) && !SINGULARS.has(word);

  return PLURALS.has(word) || isRegular;
}

/**
 * The indexes of the tokens in a range that stand outside any bracket of the range.
 * @param {{ from: number, to: number, tokens: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {readonly number[]}
 */
function readTopLevel({ from, to, tokens }) {
  const indexes = [];
  let depth = 0;

  for (let index = from; index < to; index += 1) {
    const value = tokens[index]?.kind === 'operator' ? tokens[index]?.value ?? '' : '';

    if (CLOSERS.has(value)) {
      depth -= 1;
    }

    if (depth === 0) {
      indexes.push(index);
    }

    if (OPENERS.has(value)) {
      depth += 1;
    }
  }

  return indexes;
}

/**
 * Tell whether an annotation names a dict, set or other mapping type. A bare `dict` or `Mapping`, or one with `str`
 * keys and `Any` or `object` values, holds a decoded record.
 * @param {{ annotation: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isCollectionType({ annotation }) {
  let head = 0;

  while (QUALIFIERS.has(annotation[head]?.value ?? '') && annotation[head + 1]?.value === '.') {
    head += 2;
  }

  if (annotation[head]?.value === 'Optional' && annotation[head + 1]?.value === '[') {
    return isCollectionType({ annotation: annotation.slice(head + 2) });
  }

  const name = annotation[head]?.value ?? '';
  const subscript = annotation.slice(head + 2, head + 5).map((token) => token.value);
  const isRecord = RECORD_TYPES.has(name) && (annotation[head + 1]?.value !== '[' || (subscript[0] === 'str' && subscript[1] === ',' && RECORD_VALUES.has(subscript[2] ?? '')));

  return annotation[head]?.kind === 'name' && annotation[head + 1]?.value !== '.' && TYPES.has(name) && !isRecord;
}

/**
 * Tell whether a value builds a dict or set: a set display, a comprehension, or a call of `set`, `frozenset`, another
 * collection type, or `dict` with a positional argument. A written dict and `dict` with keywords build a record, and a
 * dict comprehension over a written list of strings builds a record's keys. An empty `{}` is filled as a map.
 * @param {{ value: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isCollectionValue({ value }) {
  const first = value[0]?.value;
  const isDisplay = first === '{' && readTopLevel({ from: 0, to: value.length, tokens: value }).length === 2;

  if (isDisplay) {
    const inner = readTopLevel({ from: 1, to: value.length - 1, tokens: value }).map((index) => value[index]);
    const loop = inner.findIndex((token) => token?.value === 'for');

    if (loop >= 0) {
      const isPairs = inner.slice(0, loop).some((token) => token?.value === ':');
      const after = inner.slice(inner.findIndex((token, index) => index > loop && token?.value === 'in') + 1);
      const isWrittenKeys = after[0] !== undefined && OPENERS.has(after[0].value) && isWrittenStrings({ open: after[0], value });

      return !(isPairs && isWrittenKeys);
    }

    return value.length === 2 || !inner.some((token) => token?.value === ':' || token?.value === '**');
  }

  const callee = value[0]?.value === 'collections' && value[1]?.value === '.' ? value[2]?.value : first;
  const open = value[0]?.value === 'collections' ? 3 : 1;
  const isCall = value[open]?.value === '(' && value.at(-1)?.value === ')';

  if (isCall && callee === 'dict') {
    const parts = readTopLevel({ from: open + 1, to: value.length - 1, tokens: value }).map((index) => value[index]?.value);

    return parts.length > 0 && !parts.includes('=') && !parts.includes('**');
  }

  return isCall && CONSTRUCTORS.has(callee ?? '');
}

/**
 * Tell whether the bracket that opens at a token holds only written strings and commas.
 * @param {{ open: import('./lib/tokenize-source.mjs').Token, value: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isWrittenStrings({ open, value }) {
  const start = value.indexOf(open);
  const inner = [];
  let depth = 0;

  for (const token of value.slice(start)) {
    depth += OPENERS.has(token.value) ? 1 : 0;
    depth -= CLOSERS.has(token.value) ? 1 : 0;

    if (depth === 0) {
      break;
    }

    inner.push(token);
  }

  const parts = inner.slice(1);

  return parts.length > 0 && parts.every((token) => token.kind === 'string' || token.value === ',') && parts.some((token) => token.kind === 'string');
}

/**
 * Tell whether a declaration holds a dict, set or frozenset, by its annotation or its value. An empty `{}` under an
 * annotation takes the annotated type, such as a typed record.
 * @param {Pick<import('./read-declarations.mjs').Declaration, 'annotation' | 'value'>} input
 * @returns {boolean}
 */
function holdsCollection({ annotation, value }) {
  const isEmptyDisplay = value.length === 2 && value[0]?.value === '{';
  const isAnnotated = annotation.length > 0;

  return (isAnnotated && isCollectionType({ annotation })) || (!(isAnnotated && isEmptyDisplay) && isCollectionValue({ value }));
}

/**
 * The names of one source that hold a collection and end in a singular word.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return readDeclarations({ source })
    .filter((declaration) => {
      const { kind, name } = declaration;
      const words = splitWords({ name });
      const keyed = words.indexOf('by');
      const last = keyed > 0 ? words[keyed - 1] : words.at(-1);

      return KINDS.has(kind) && name !== '_' && !isDunder({ name }) && holdsCollection(declaration) && !isPlural({ word: last ?? '' });
    })
    .map(({ name, offset }) => ({ label: `end \`${name}\` with a plural noun of what it holds, such as \`users_by_id\``, offset }));
}

await runCheck({ inspect });
