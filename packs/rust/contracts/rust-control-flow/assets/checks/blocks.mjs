/** What the control-flow checks share: where the statements of a block start and end, and where its bodies are. */

/**
 * One statement of a block. `first` and `last` index its tokens in `source.code`; `head` indexes
 * its first token after attributes and a loop label.
 * @typedef {{ readonly first: number, readonly head: number, readonly last: number }} Statement
 */

const ITEM_KEYWORDS = new Set(['enum', 'fn', 'impl', 'mod', 'struct', 'trait', 'union']);
const BLOCK_KEYWORDS = new Set(['for', 'if', 'loop', 'match', 'unsafe', 'while']);
const QUALIFIERS = new Set(['async', 'default', 'extern', 'unsafe']);

/**
 * The index of the body's `{`: the first `{` at bracket depth zero from `from` outside a pattern, or -1 when a `;`
 * comes first. A pattern runs from each `let` to its `=`, and from a `for` loop's start to `in`. The `{` of an
 * `impl ... for Type` body is followed by no `in` or `|`, so it is still the body.
 * @param {{ code: readonly import('./lib/tokenize-source.mjs').Token[], from: number, partners: ReadonlyMap<number, number> }} input
 * @returns {number}
 */
export function findBody({ code, from, partners }) {
  let pattern = code[from - 1]?.value === 'for' ? 'in' : '';

  for (let index = from; index < code.length; index += 1) {
    const value = code[index]?.value;
    const end = partners.get(index) ?? index;
    const inPattern = pattern === '=' || (pattern === 'in' && ['in', '|'].includes(code[end + 1]?.value ?? ''));

    if (value === '{' && !inPattern) {
      return index;
    }

    if (value === ';' || value === '}') {
      return -1;
    }

    if (value === 'let') {
      pattern = '=';
    } else if (value === pattern) {
      pattern = '';
    }

    index = Math.max(index, end);
  }

  return -1;
}

/**
 * Where the statement that starts at `start` ends: the head index, and the index of its last token.
 * @param {{ close: number, source: import('./lib/read-source.mjs').Source, start: number }} input
 * @returns {Statement}
 */
function readStatement({ close, source, start }) {
  const { code, partners } = source;
  let head = start;

  while (code[head]?.value === '#' && partners.has(head + 1)) {
    head = (partners.get(head + 1) ?? head) + 1;
  }

  if (code[head]?.kind === 'lifetime' && code[head + 1]?.value === ':') {
    head += 2;
  }

  let probe = head;

  if (code[probe]?.value === 'pub') {
    probe += code[probe + 1]?.value === '(' ? 1 + (partners.get(probe + 1) ?? probe) - probe : 1;
  }

  while (QUALIFIERS.has(code[probe]?.value ?? '') || (code[probe]?.value === 'const' && ['async', 'extern', 'fn', 'unsafe'].includes(code[probe + 1]?.value ?? ''))) {
    probe += code[probe]?.value === 'extern' && code[probe + 1]?.kind === 'string' ? 2 : 1;
  }

  const word = code[probe]?.value ?? '';
  const macro = code[probe]?.kind === 'identifier' && code[probe + 1]?.value === '!' && code[probe + 2]?.value === '{';
  const bodied = BLOCK_KEYWORDS.has(word) || ITEM_KEYWORDS.has(word) || word === '{' || macro;

  if (!bodied) {
    return { first: start, head, last: scanToSemicolon({ close, from: head, source }) };
  }

  let last = readBodies({ close, from: macro ? probe + 2 : probe, source });

  if (code[last + 1]?.value === ';') {
    last += 1;
  } else if (['.', '?'].includes(code[last + 1]?.value ?? '') && code[last]?.value === '}') {
    last = scanToSemicolon({ close, from: last + 1, source });
  }

  return { first: start, head, last };
}

/**
 * The index of the `;` that ends the statement, or the token before `close`.
 * @param {{ close: number, from: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {number}
 */
function scanToSemicolon({ close, from, source }) {
  const { code, partners } = source;

  for (let index = from; index < close; index += 1) {
    if (code[index]?.value === ';') {
      return index;
    }

    index = Math.max(index, partners.get(index) ?? index);
  }

  return close - 1;
}

/**
 * The last token of a block-like statement: its body, and the `else` bodies that follow an `if`.
 * @param {{ close: number, from: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {number}
 */
function readBodies({ close, from, source }) {
  const { code, partners } = source;
  const body = findBody({ code, from: code[from]?.value === '{' ? from : from + 1, partners });

  if (body === -1 || body >= close) {
    return scanToSemicolon({ close, from, source });
  }

  const end = partners.get(body) ?? body;

  if (code[end + 1]?.value === 'else') {
    return readBodies({ close, from: end + 2, source });
  }

  return end;
}

/**
 * The statements of the block that opens at `open`.
 * @param {{ open: number, source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Statement[]}
 */
export function splitStatements({ open, source }) {
  const close = source.partners.get(open) ?? open;
  const statements = [];

  for (let index = open + 1; index < close; ) {
    if (source.code[index]?.value === ';') {
      index += 1;
      continue;
    }

    const statement = readStatement({ close, source, start: index });

    statements.push(statement);
    index = statement.last + 1;
  }

  return statements;
}

/**
 * Every `{` of a source that opens a list of statements or items: all but the bodies of
 * `macro_rules!` and of macro calls.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly number[]}
 */
export function listBlocks({ source }) {
  const { code } = source;
  const blocks = [];
  let skipUntil = -1;

  for (const [index, token] of code.entries()) {
    const macro = code[index - 1]?.value === '!' || (code[index - 2]?.value === '!' && code[index - 1]?.kind === 'identifier');

    if (code[index - 1]?.value === '!' && code[index - 2]?.value === 'macro_rules') {
      skipUntil = source.partners.get(index) ?? index;
    }

    if (token.value === '{' && index > skipUntil && !macro) {
      blocks.push(index);
    }
  }

  return blocks;
}
