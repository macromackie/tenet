/**
 * Find the items of a Rust source in its tokens: `fn`, `struct`, `enum`, `union`, `trait`,
 * `impl`, `mod`, `use`, `const`, `static`, `type`, `extern crate`, `extern` blocks and
 * `macro_rules!`, with their attributes, visibility, doc comments and nesting.
 */

import { readDocs } from './read-docs.mjs';

/**
 * One attribute. `open` and `close` index the `[` and `]` in `source.code`. `name` is its path,
 * such as `derive` or `tokio::test`, and `text` the source between the brackets.
 * @typedef {{ readonly close: number, readonly inner: boolean, readonly name: string, readonly open: number, readonly start: number, readonly text: string }} Attribute
 */

/**
 * One item. Indexes point into `source.code`. `first` is the item's first token, an attribute
 * or its visibility; `keyword` the token that names its kind; `body` the `{` of its body or -1;
 * `end` its last token. `parent` indexes the enclosing item in the returned list, or is -1.
 * For an `impl`, `name` is the self type and `trait` the implemented trait, or empty. `docs`
 * holds its outer doc comments.
 * @typedef {{ readonly attributes: readonly Attribute[], readonly body: number, readonly docs: readonly import('./tokenize-source.mjs').Token[], readonly end: number, readonly first: number, readonly keyword: number, readonly kind: string, readonly name: string, parent: number, readonly qualifiers: readonly string[], readonly trait: string, readonly visibility: string }} Item
 */

/** @typedef {{ readonly source: import('./read-source.mjs').Source }} FindItemsInput */

/** @typedef {readonly import('./tokenize-source.mjs').Token[]} Tokens */

const KEYWORDS = new Set(['const', 'enum', 'fn', 'impl', 'mod', 'static', 'struct', 'trait', 'type', 'use']);
const BODIED = new Set(['enum', 'extern', 'fn', 'impl', 'macro_rules', 'mod', 'struct', 'trait', 'union']);
const QUALIFIERS = new Set(['async', 'default', 'safe', 'unsafe']);
const STATEMENT_ENDS = new Set([';', '{', '}']);
const SCOPES = new Set(['crate', 'in', 'self', 'super']);

/**
 * Every attribute of a source, outer `#[…]` and inner `#![…]`, in source order.
 * @param {FindItemsInput} input The source.
 * @returns {readonly Attribute[]} The attributes.
 */
export function findAttributes({ source }) {
  const attributes = [];

  for (const [index, token] of source.code.entries()) {
    const attribute = token.value === '#' ? readAttribute({ index, source }) : undefined;

    if (attribute !== undefined) {
      attributes.push(attribute);
    }
  }

  return attributes;
}

/**
 * Every item of a source in source order, nested items included.
 * @param {FindItemsInput} input The source.
 * @returns {readonly Item[]} The items.
 */
export function findItems({ source }) {
  const { code } = source;
  /** @type {Item[]} */
  const items = [];

  for (let index = 0; index < code.length; index += 1) {
    const item = startsStatement({ index, source }) ? readItem({ index, source }) : undefined;

    if (item !== undefined) {
      items.push(item);
      index = item.keyword;
    }
  }

  linkParents({ items });

  return items;
}

/**
 * Tell whether a statement or item can start at `index`: at the start of the file, or after `;`,
 * `{`, `}` or an inner attribute.
 * @param {{ index: number, source: import('./read-source.mjs').Source }} input
 * @returns {boolean}
 */
function startsStatement({ index, source }) {
  const { code, partners } = source;
  const previous = code[index - 1]?.value ?? ';';
  const open = partners.get(index - 1) ?? 0;

  return STATEMENT_ENDS.has(previous) || (previous === ']' && code[open - 1]?.value === '!' && code[open - 2]?.value === '#');
}

/**
 * The source text of the code tokens from `from` to `to`, both included, with single spaces.
 * @param {{ code: Tokens, from: number, to: number }} input
 * @returns {string}
 */
export function joinTokens({ code, from, to }) {
  return code.slice(from, to + 1).map((token) => token.value).join(' ');
}

/**
 * The attribute whose `#` is at `index`, or undefined.
 * @param {{ index: number, source: import('./read-source.mjs').Source }} input
 * @returns {Attribute | undefined}
 */
function readAttribute({ index, source }) {
  const { code, partners, text } = source;
  const inner = code[index + 1]?.value === '!';
  const open = inner ? index + 2 : index + 1;
  const close = partners.get(open);

  if (code[open]?.value !== '[' || close === undefined) {
    return;
  }

  let last = open + 1;

  while (code[last]?.kind === 'identifier' || code[last]?.value === '::') {
    last += 1;
  }

  const name = code.slice(open + 1, last).map((token) => token.value).join('');
  const inside = text.slice(code[open]?.end ?? 0, code[close]?.start ?? 0);

  return { close, inner, name, open, start: code[index]?.start ?? 0, text: inside };
}

/**
 * The item that starts at `index`, or undefined when no item starts there.
 * @param {{ index: number, source: import('./read-source.mjs').Source }} input
 * @returns {Item | undefined}
 */
function readItem({ index, source }) {
  const { code } = source;
  const attributes = [];
  let position = index;

  while (code[position]?.value === '#') {
    const attribute = readAttribute({ index: position, source });

    if (attribute === undefined || attribute.inner) {
      return;
    }

    attributes.push(attribute);
    position = attribute.close + 1;
  }

  const { next, visibility } = readVisibility({ code, index: position, partners: source.partners });
  const head = readHead({ code, index: next });

  if (head === undefined) {
    return;
  }

  const { body, end } = readExtent({ code, kind: head.kind, partners: source.partners, start: head.keyword + 1 });
  const named = readName({ code, end, head, partners: source.partners });

  return { attributes, body, docs: readDocs({ first: index, keyword: head.keyword, source }), end, first: index, ...head, ...named, parent: -1, visibility };
}

/**
 * The visibility at `index`, such as `pub` or `pub(crate)`, and the index after it.
 * @param {{ code: Tokens, index: number, partners: ReadonlyMap<number, number> }} input
 * @returns {{ next: number, visibility: string }}
 */
function readVisibility({ code, index, partners }) {
  if (code[index]?.value !== 'pub') {
    return { next: index, visibility: '' };
  }

  const close = partners.get(index + 1);

  if (code[index + 1]?.value === '(' && SCOPES.has(code[index + 2]?.value ?? '') && close !== undefined) {
    return { next: close + 1, visibility: code.slice(index, close + 1).map((token) => token.value).join('') };
  }

  return { next: index + 1, visibility: 'pub' };
}

/**
 * The qualifiers and keyword of an item whose head starts at `index`, or undefined.
 * @param {{ code: Tokens, index: number }} input
 * @returns {{ keyword: number, kind: string, qualifiers: readonly string[] } | undefined}
 */
function readHead({ code, index }) {
  const qualifiers = [];
  let position = index;

  for (;;) {
    const value = code[position]?.value ?? '';
    const following = code[position + 1]?.value ?? '';

    if (value === 'extern' && following === 'crate') {
      return { keyword: position, kind: 'extern crate', qualifiers };
    }

    if (value === 'extern') {
      const after = code[position + 1]?.kind === 'string' ? position + 2 : position + 1;

      if (code[after]?.value === '{') {
        return { keyword: position, kind: 'extern', qualifiers };
      }

      qualifiers.push(value);
      position = after;
    } else if (QUALIFIERS.has(value) || (value === 'const' && ['async', 'extern', 'fn', 'unsafe'].includes(following))) {
      qualifiers.push(value);
      position += 1;
    } else {
      const kind = readKind({ code, index: position });

      return kind === undefined ? undefined : { keyword: position, kind, qualifiers };
    }
  }
}

/**
 * The kind of item whose keyword is at `index`, or undefined when the token names no item.
 * @param {{ code: Tokens, index: number }} input
 * @returns {string | undefined}
 */
function readKind({ code, index }) {
  const value = code[index]?.value ?? '';
  const next = code[index + 1];

  if (value === 'macro_rules' && next?.value === '!') {
    return value;
  }

  if (value === 'union' && next?.kind === 'identifier' && ['<', 'where', '{'].includes(code[index + 2]?.value ?? '')) {
    return value;
  }

  if (!KEYWORDS.has(value) || next === undefined) {
    return;
  }

  const named = next.kind === 'identifier' || (value === 'static' && next.value === 'mut');

  return named || value === 'impl' || value === 'use' ? value : undefined;
}

/**
 * Where an item ends: at its body's closing `}`, or at the `;` that ends it. Brackets are
 * skipped whole, and only kinds that can have a body stop at a `{`.
 * @param {{ code: Tokens, kind: string, partners: ReadonlyMap<number, number>, start: number }} input
 * @returns {{ body: number, end: number }}
 */
function readExtent({ code, kind, partners, start }) {
  for (let index = start; index < code.length; index += 1) {
    const value = code[index]?.value;

    if (value === '{' && BODIED.has(kind)) {
      return { body: index, end: partners.get(index) ?? code.length - 1 };
    }

    if (value === ';') {
      return { body: -1, end: index };
    }

    index = Math.max(index, partners.get(index) ?? index);
  }

  return { body: -1, end: code.length - 1 };
}

/**
 * An item's name and, for an `impl`, its trait.
 * @param {{ code: Tokens, end: number, head: { keyword: number, kind: string }, partners: ReadonlyMap<number, number> }} input
 * @returns {{ name: string, trait: string }}
 */
function readName({ code, end, head, partners }) {
  const { keyword, kind } = head;

  if (kind === 'impl') {
    return readImplName({ code, keyword, partners });
  }

  if (kind === 'use') {
    return { name: joinTokens({ code, from: keyword + 1, to: end - 1 }), trait: '' };
  }

  const skip = { 'extern crate': 2, macro_rules: 2, static: code[keyword + 1]?.value === 'mut' ? 2 : 1 };

  return { name: code[keyword + (skip[kind] ?? 1)]?.name ?? '', trait: '' };
}

/**
 * The self type and trait of the `impl` at `keyword`, as token text without generic parameters
 * of the `impl` itself.
 * @param {{ code: Tokens, keyword: number, partners: ReadonlyMap<number, number> }} input
 * @returns {{ name: string, trait: string }}
 */
function readImplName({ code, keyword, partners }) {
  let index = code[keyword + 1]?.value === '<' ? skipAngles({ code, index: keyword + 1 }) : keyword + 1;
  const parts = [[]];
  let depth = 0;

  for (; index < code.length; index += 1) {
    const value = code[index]?.value ?? '';

    if (depth === 0 && (value === '{' || value === 'where' || value === ';')) {
      break;
    }

    depth += ({ '<': 1, '<<': 2, '>': -1, '>>': -2 })[value] ?? 0;

    if (depth === 0 && value === 'for' && parts.length === 1) {
      parts.push([]);
    } else {
      const close = partners.get(index) ?? index;

      parts.at(-1)?.push(...code.slice(index, close + 1).map((token) => token.value));
      index = Math.max(index, close);
    }
  }

  const [first = [], second] = parts;

  return second === undefined ? { name: first.join(''), trait: '' } : { name: second.join(''), trait: first.join('') };
}

/**
 * The index after the `>` that closes the `<` at `index`.
 * @param {{ code: Tokens, index: number }} input
 * @returns {number}
 */
export function skipAngles({ code, index }) {
  let depth = 0;

  for (let position = index; position < code.length; position += 1) {
    depth += ({ '<': 1, '<<': 2, '>': -1, '>=': -1, '>>': -2, '>>=': -2 })[code[position]?.value ?? ''] ?? 0;

    if (depth <= 0) {
      return position + 1;
    }
  }

  return code.length;
}

/**
 * Set each item's `parent` to the innermost item whose body holds it.
 * @param {{ items: Item[] }} input
 */
function linkParents({ items }) {
  const open = [];

  for (const [index, item] of items.entries()) {
    while (open.length > 0 && (items[open.at(-1) ?? 0]?.end ?? 0) < item.keyword) {
      open.pop();
    }

    item.parent = open.at(-1) ?? -1;

    if (item.body !== -1) {
      open.push(index);
    }
  }
}
