/**
 * What the naming checks share: every name a source declares, with its kind and its type.
 * Items, fields, enum variants, function and closure parameters, `let` and `for` bindings and
 * generic parameters are found. Names in `match` arms are not.
 */
import { findItems, isTestItem, skipAngles } from './lib/index.mjs';

/**
 * One declared name. `index` is its token in `source.code`. `type` is the range `[from, to)` of
 * its written type, and `init` the range of its `let` initializer, both or either undefined.
 * `owner` is the item that holds a field, variant, parameter or generic, and `fixed` tells that
 * a trait or a foreign block dictates the name of a function.
 * @typedef {{ readonly fixed: boolean, readonly index: number, readonly init: readonly [number, number] | undefined, readonly itemKind: string, readonly kind: 'binding' | 'field' | 'generic' | 'item' | 'param' | 'variant', readonly name: string, readonly owner: import('./lib/find-items.mjs').Item | undefined, readonly type: readonly [number, number] | undefined }} Declaration
 */

const NAMED_ITEMS = new Set(['const', 'enum', 'fn', 'mod', 'static', 'struct', 'trait', 'type', 'union']);
const GENERIC_ITEMS = new Set(['enum', 'fn', 'impl', 'struct', 'trait', 'type', 'union']);
const NOT_BINDINGS = new Set(['Self', 'as', 'box', 'crate', 'false', 'in', 'mut', 'ref', 'self', 'super', 'true']);
const CLOSURE_AFTER = new Set([':', ',', ';', '(', '=', '=>', '[', 'move', 'return', '{']);
const ANGLES = { '<': 1, '<<': 2, '>': -1, '>>': -2 };

/**
 * Split the tokens from `from` up to `to` at commas outside brackets and angle brackets.
 * @param {{ from: number, partners: ReadonlyMap<number, number>, code: readonly import('./lib/tokenize-source.mjs').Token[], to: number }} input
 * @returns {readonly (readonly [number, number])[]} Each segment as `[first, last]`, empty ones left out.
 */
function splitList({ code, from, partners, to }) {
  const segments = [];
  let first = from;
  let angles = 0;

  for (let index = from; index <= to + 1; index += 1) {
    const value = code[index]?.value ?? '';

    if (index === to + 1 || (value === ',' && angles <= 0)) {
      if (index - 1 >= first) {
        segments.push(/** @type {const} */ ([first, index - 1]));
      }

      first = index + 1;
      angles = 0;
    } else {
      angles += ANGLES[value] ?? 0;
      index = Math.max(index, partners.get(index) ?? index);
    }
  }

  return segments;
}

/**
 * The binding names a pattern between `from` and `to` declares: lower-case identifiers that are not
 * keywords, paths, calls or struct field names.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, to: number }} input
 * @returns {readonly number[]} Token indexes.
 */
function readPattern({ code, from, to }) {
  const found = [];
  let braces = 0;

  for (let index = from; index <= to; index += 1) {
    const token = code[index];
    const next = code[index + 1]?.value ?? '';
    braces += token?.value === '{' ? 1 : token?.value === '}' ? -1 : 0;

    const plain = token?.kind === 'identifier' && !NOT_BINDINGS.has(token.name) && token.name !== '_' && /^[a-z_]/u.test(token.name);
    const reference = ['(', '::', '!', '{'].includes(next) || code[index - 1]?.value === '::' || (braces > 0 && next === ':');

    if (plain && !reference) {
      found.push(index);
    }
  }

  return found;
}

/**
 * The end of a type that starts at `from`: the first token at bracket and angle depth zero that
 * is one of `stops`, or `limit`.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, limit: number, partners: ReadonlyMap<number, number>, stops: readonly string[] }} input
 * @returns {number} The index of the stop token.
 */
function findStop({ code, from, limit, partners, stops }) {
  let angles = 0;

  for (let index = from; index < limit; index += 1) {
    const value = code[index]?.value ?? '';

    if (angles <= 0 && stops.includes(value)) {
      return index;
    }

    angles += ANGLES[value] ?? 0;
    index = Math.max(index, partners.get(index) ?? index);
  }

  return limit;
}

/**
 * Every declared name of a source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Declaration[]}
 */
export function listDeclarations({ source }) {
  const { code, partners } = source;
  const items = findItems({ source });
  /** @type {Declaration[]} */
  const found = [];

  /**
   * Record one declaration.
   * @param {Partial<Declaration> & { index: number, kind: Declaration['kind'] }} input
   */
  const add = ({ index, kind, ...rest }) => {
    found.push({ fixed: false, init: undefined, itemKind: '', name: code[index]?.name ?? '', owner: undefined, type: undefined, ...rest, index, kind });
  };

  /**
   * Record the fields of a body that opens at `open`, or a parameter list, as `name: type` segments.
   * @param {{ kind: 'field' | 'param', open: number, owner: import('./lib/find-items.mjs').Item }} input
   */
  const addTyped = ({ kind, open, owner }) => {
    const close = partners.get(open) ?? open;

    for (const [first, last] of splitList({ code, from: open + 1, partners, to: close - 1 })) {
      let start = first;

      while (code[start]?.value === '#') {
        start = (partners.get(start + 1) ?? start) + 1;
      }

      if (code[start]?.value === 'pub') {
        start += code[start + 1]?.value === '(' ? (partners.get(start + 1) ?? start) - start + 1 : 1;
      }

      const colon = findStop({ code, from: start, limit: last + 1, partners, stops: [':'] });
      const type = colon < last ? /** @type {const} */ ([colon + 1, last + 1]) : undefined;
      const names = kind === 'field' ? (code[start]?.kind === 'identifier' && colon === start + 1 ? [start] : []) : readPattern({ code, from: start, to: colon - 1 });

      for (const index of names) {
        add({ index, kind, owner, type: names.length === 1 ? type : undefined });
      }
    }
  };

  /**
   * Record the generic parameters of a `<...>` group that opens at `open`.
   * @param {{ open: number, owner: import('./lib/find-items.mjs').Item }} input
   */
  const addGenerics = ({ open, owner }) => {
    const close = skipAngles({ code, index: open }) - 1;

    for (const [first, last] of splitList({ code, from: open + 1, partners, to: close - 1 })) {
      let start = first;

      while (code[start]?.value === '#') {
        start = (partners.get(start + 1) ?? start) + 1;
      }

      start += code[start]?.value === 'const' ? 1 : 0;

      if (code[start]?.kind === 'identifier' && start <= last) {
        add({ index: start, kind: 'generic', owner });
      }
    }
  };

  for (const item of items.filter((candidate) => NAMED_ITEMS.has(candidate.kind) || candidate.kind === 'impl')) {
    const parent = items[item.parent];
    const fixed = item.kind === 'fn' && parent !== undefined && ((parent.kind === 'impl' && parent.trait !== '') || parent.kind === 'extern');
    const name = item.keyword + (item.kind === 'static' && code[item.keyword + 1]?.value === 'mut' ? 2 : 1);
    const generics = item.kind === 'impl' ? item.keyword + 1 : name + 1;
    const hasType = (item.kind === 'const' || item.kind === 'static') && code[name + 1]?.value === ':';
    const stop = hasType ? findStop({ code, from: name + 2, limit: item.end, partners, stops: ['=', ';'] }) : 0;

    if (item.kind !== 'impl') {
      add({ fixed, index: name, itemKind: item.kind, kind: 'item', owner: item, type: hasType ? [name + 2, stop] : undefined });
    }

    if (GENERIC_ITEMS.has(item.kind) && code[generics]?.value === '<') {
      addGenerics({ open: generics, owner: item });
    }

    if (item.kind === 'fn') {
      const open = code[generics]?.value === '<' ? skipAngles({ code, index: generics }) : generics;

      if (code[open]?.value === '(') {
        addTyped({ kind: 'param', open, owner: item });
      }
    }

    if ((item.kind === 'struct' || item.kind === 'union') && item.body !== -1) {
      addTyped({ kind: 'field', open: item.body, owner: item });
    }

    if (item.kind === 'enum' && item.body !== -1) {
      for (const [first, last] of splitList({ code, from: item.body + 1, partners, to: (partners.get(item.body) ?? item.body) - 1 })) {
        let start = first;

        while (code[start]?.value === '#') {
          start = (partners.get(start + 1) ?? start) + 1;
        }

        add({ index: start, itemKind: 'variant', kind: 'variant', owner: item });

        if (code[start + 1]?.value === '{' && start + 1 <= last) {
          addTyped({ kind: 'field', open: start + 1, owner: item });
        }
      }
    }
  }

  for (const [index, token] of code.entries()) {
    const owner = ['let', 'for', '|'].includes(token.value) ? items.findLast((item) => item.body !== -1 && item.body < index && index < item.end) : undefined;

    if (token.value === 'let' && token.kind === 'identifier') {
      const colon = findStop({ code, from: index + 1, limit: code.length, partners, stops: [':', '=', ';'] });
      const equals = code[colon]?.value === ':' ? findStop({ code, from: colon + 1, limit: code.length, partners, stops: ['=', ';'] }) : colon;
      const conditional = ['if', 'while'].includes(code[index - 1]?.value ?? '') || ['&&', '||'].includes(code[index - 1]?.value ?? '');
      let end = equals + 1;

      for (; end < code.length && code[end]?.value !== ';' && !(conditional && code[end]?.value === '{') && code[end]?.value !== 'else'; end += 1) {
        end = Math.max(end, partners.get(end) ?? end);
      }

      const names = readPattern({ code, from: index + 1, to: colon - 1 });

      for (const name of names) {
        add({ index: name, init: code[equals]?.value === '=' ? [equals + 1, end] : undefined, kind: 'binding', owner, type: code[colon]?.value === ':' && names.length === 1 ? [colon + 1, equals] : undefined });
      }
    }

    if (token.value === 'for' && token.kind === 'identifier') {
      const loop = findStop({ code, from: index + 1, limit: code.length, partners, stops: ['in', '{', ';'] });

      if (code[loop]?.value === 'in' && code[index + 1]?.value !== '<') {
        readPattern({ code, from: index + 1, to: loop - 1 }).forEach((name) => add({ index: name, kind: 'binding', owner }));
      }
    }

    const closure = token.value === '|' && (CLOSURE_AFTER.has(code[index - 1]?.value ?? '') || index === 0);

    if (closure) {
      const close = findStop({ code, from: index + 1, limit: code.length, partners, stops: ['|'] });

      for (const [first, last] of splitList({ code, from: index + 1, partners, to: close - 1 })) {
        const colon = findStop({ code, from: first, limit: last + 1, partners, stops: [':'] });
        const names = readPattern({ code, from: first, to: colon - 1 });

        names.forEach((name) => add({ index: name, kind: 'param', owner, type: colon < last && names.length === 1 ? [colon + 1, last + 1] : undefined }));
      }
    }
  }

  return found;
}

/**
 * Tell whether a declaration sits in test code: a test item, or an item below one.
 * @param {{ declaration: Declaration, items: readonly import('./lib/find-items.mjs').Item[] }} input
 * @returns {boolean}
 */
export function isInTest({ declaration, items }) {
  let owner = declaration.owner;

  for (; owner !== undefined; owner = items[owner.parent]) {
    if (isTestItem({ item: owner })) {
      return true;
    }
  }

  return false;
}

/**
 * The tokens of a declared type, with leading references, `mut`, lifetimes and wrappers that do
 * not change what the value is, such as `Option` and `Arc`, taken off.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], declaration: Declaration, wrappers?: ReadonlySet<string> }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
export function readType({ code, declaration, wrappers = new Set(['Arc', 'Box', 'Cow', 'Mutex', 'Option', 'Rc', 'RefCell', 'RwLock']) }) {
  if (declaration.type === undefined) {
    return [];
  }

  let tokens = code.slice(declaration.type[0], declaration.type[1]);

  for (;;) {
    const skip = tokens.findIndex((token) => !(token.value === '&' || token.value === 'mut' || token.value === 'dyn' || token.kind === 'lifetime'));
    tokens = tokens.slice(Math.max(skip, 0));

    if (tokens[1]?.value === '<' && wrappers.has(tokens[0]?.value ?? '')) {
      tokens = tokens.slice(2);
    } else {
      return tokens;
    }
  }
}
