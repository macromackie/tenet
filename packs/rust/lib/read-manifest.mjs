/**
 * A reader for the TOML that `Cargo.toml` and `rust-toolchain.toml` use: tables, arrays of
 * tables, dotted and quoted keys, strings of all four kinds, numbers, booleans, arrays and
 * inline tables. Dates are kept as text. It also keeps each key's line and the comments beside
 * it, because a comment is where a manifest gives a reason.
 */
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { SourceError } from './tokenize-source.mjs';

/**
 * One `key = value` line. `key` is the full path from the document root, `comments` holds the
 * comment on the same line and the comment lines right above it, without `#`.
 * @typedef {{ readonly comments: readonly string[], readonly key: readonly string[], readonly line: number, readonly value: unknown }} Entry
 */

/**
 * One manifest. `value` is the whole document as plain objects and arrays.
 * @typedef {{ readonly entries: readonly Entry[], readonly path: string, readonly text: string, readonly value: Record<string, unknown> }} Manifest
 */

/** @typedef {{ readonly file: string, readonly scope: string }} ReadManifestInput */

/**
 * @typedef {{ above: string[], readonly entries: Entry[], readonly file: string, position: number, readonly root: Record<string, unknown>, table: Record<string, unknown>, tablePath: string[], readonly text: string }} ParseState
 */

const BARE_KEY = /[\w-]+/uy;
const ATOM = /[\w+\-.:]+/uy;
const NUMERIC = /^[+-]?(?:\d[\d_]*(?:\.[\d_]+)?(?:[eE][+-]?\d+)?|0x[\da-fA-F_]+|0o[0-7_]+|0b[01_]+|inf|nan)$/u;
const ESCAPES = new Map([['"', '"'], ['\\', '\\'], ['b', '\b'], ['f', '\f'], ['n', '\n'], ['r', '\r'], ['t', '\t']]);

/**
 * Read and parse one TOML file under the scope.
 * @param {ReadManifestInput} input The scope folder and the file relative to it.
 * @returns {Promise<Manifest>} The manifest.
 */
export async function readManifest({ file, scope }) {
  return parseManifest({ file, text: await readFile(path.join(scope, file), 'utf-8') });
}

/**
 * Parse TOML text. Text that is not valid in this subset fails with a `SourceError`.
 * @param {{ file: string, text: string }} input The path to report and the text.
 * @returns {Manifest} The manifest.
 */
export function parseManifest({ file, text }) {
  const root = {};
  /** @type {ParseState} */
  const state = { above: [], entries: [], file, position: 0, root, table: root, tablePath: [], text };

  while (state.position < text.length) {
    parseLine({ state });
  }

  return { entries: state.entries, path: file, text, value: root };
}

/**
 * The value at a key path, or undefined.
 * @param {{ key: readonly string[], value: unknown }} input
 * @returns {unknown}
 */
export function lookup({ key, value }) {
  let current = value;

  for (const part of key) {
    if (typeof current !== 'object' || current === null || Array.isArray(current) || !Object.hasOwn(current, part)) {
      return;
    }

    current = current[part];
  }

  return current;
}

/**
 * Parse one line: blank, a comment, a table header or a key-value pair.
 * @param {{ state: ParseState }} input
 */
function parseLine({ state }) {
  skipSpaces({ state });
  const { text } = state;
  const character = text[state.position];

  if (character === '\n' || character === '\r' || character === undefined) {
    state.position += 1;
    state.above = [];
  } else if (character === '#') {
    state.above.push(readComment({ state }));
    state.position += 1;
  } else if (character === '[') {
    parseHeader({ state });
  } else {
    parseEntry({ state });
  }
}

/**
 * Parse a `[table]` or `[[array of tables]]` header and make it the current table.
 * @param {{ state: ParseState }} input
 */
function parseHeader({ state }) {
  const array = state.text.startsWith('[[', state.position);
  state.position += array ? 2 : 1;
  const key = readKey({ state });
  expect({ state, value: array ? ']]' : ']' });

  const parent = descend({ create: true, key: key.slice(0, -1), state, table: state.root });
  const last = key.at(-1) ?? '';

  if (array) {
    const list = Array.isArray(parent[last]) ? parent[last] : [];
    const table = {};

    list.push(table);
    parent[last] = list;
    state.table = table;
  } else {
    state.table = descend({ create: true, key: [last], state, table: parent });
  }

  state.tablePath = key;
  endLine({ state });
}

/**
 * Parse a `key = value` line into the current table and record it as an entry.
 * @param {{ state: ParseState }} input
 */
function parseEntry({ state }) {
  const line = state.text.slice(0, state.position).split('\n').length;
  const key = readKey({ state });
  expect({ state, value: '=' });
  const value = readValue({ state });
  const parent = descend({ create: true, key: key.slice(0, -1), state, table: state.table });

  parent[key.at(-1) ?? ''] = value;
  skipSpaces({ state });
  const comments = [...state.above];

  if (state.text[state.position] === '#') {
    comments.unshift(readComment({ state }));
  }

  state.entries.push({ comments, key: [...state.tablePath, ...key], line, value });
  state.above = [];
  endLine({ state });
}

/**
 * The table at `key` below `table`, made when `create` is set.
 * @param {{ create: boolean, key: readonly string[], state: ParseState, table: Record<string, unknown> }} input
 * @returns {Record<string, unknown>}
 */
function descend({ create, key, state, table }) {
  let current = table;

  for (const part of key) {
    let next = current[part];

    if (Array.isArray(next)) {
      next = next.at(-1);
    }

    if (next === undefined && create) {
      next = {};
      current[part] = next;
    }

    if (typeof next !== 'object' || next === null) {
      fail({ message: `the key ${JSON.stringify(part)} is not a table`, state });
    }

    current = next;
  }

  return current;
}

/**
 * Read a dotted key such as `lints.workspace` or `target."cfg(unix)".dependencies`.
 * @param {{ state: ParseState }} input
 * @returns {string[]}
 */
function readKey({ state }) {
  const parts = [];

  for (;;) {
    skipSpaces({ state });
    const quote = state.text[state.position];

    if (quote === '"' || quote === "'") {
      parts.push(readString({ state }));
    } else {
      BARE_KEY.lastIndex = state.position;
      const match = BARE_KEY.exec(state.text);

      if (match === null) {
        fail({ message: 'expected a key', state });
      }

      parts.push(match[0]);
      state.position = BARE_KEY.lastIndex;
    }

    skipSpaces({ state });

    if (state.text[state.position] !== '.') {
      return parts;
    }

    state.position += 1;
  }
}

/**
 * Read one value: a string, an array, an inline table, a boolean, a number or a date.
 * @param {{ state: ParseState }} input
 * @returns {unknown}
 */
function readValue({ state }) {
  skipSpaces({ state });
  const character = state.text[state.position];

  if (character === '"' || character === "'") {
    return readString({ state });
  }

  if (character === '[') {
    return readArray({ state });
  }

  if (character === '{') {
    return readInlineTable({ state });
  }

  ATOM.lastIndex = state.position;
  const match = ATOM.exec(state.text);

  if (match === null) {
    fail({ message: 'expected a value', state });
  }

  state.position = ATOM.lastIndex;
  const atom = match[0];

  if (atom === 'true' || atom === 'false') {
    return atom === 'true';
  }

  return NUMERIC.test(atom) ? Number(atom.replaceAll('_', '')) : atom;
}

/**
 * Read an array, which may span lines and hold comments.
 * @param {{ state: ParseState }} input
 * @returns {unknown[]}
 */
function readArray({ state }) {
  const values = [];
  state.position += 1;

  for (;;) {
    skipBlanks({ state });

    if (state.text[state.position] === ']') {
      state.position += 1;

      return values;
    }

    values.push(readValue({ state }));
    skipBlanks({ state });

    if (state.text[state.position] === ',') {
      state.position += 1;
    } else if (state.text[state.position] !== ']') {
      fail({ message: 'expected `,` or `]` in an array', state });
    }
  }
}

/**
 * Read an inline table such as `{ workspace = true, features = ["derive"] }`.
 * @param {{ state: ParseState }} input
 * @returns {Record<string, unknown>}
 */
function readInlineTable({ state }) {
  const table = {};
  state.position += 1;

  for (;;) {
    skipSpaces({ state });

    if (state.text[state.position] === '}') {
      state.position += 1;

      return table;
    }

    const key = readKey({ state });
    expect({ state, value: '=' });
    descend({ create: true, key: key.slice(0, -1), state, table })[key.at(-1) ?? ''] = readValue({ state });
    skipSpaces({ state });

    if (state.text[state.position] === ',') {
      state.position += 1;
    } else if (state.text[state.position] !== '}') {
      fail({ message: 'expected `,` or `}` in an inline table', state });
    }
  }
}

/**
 * Read a basic, literal or multi-line string.
 * @param {{ state: ParseState }} input
 * @returns {string}
 */
function readString({ state }) {
  const { text } = state;
  const quote = text[state.position] ?? '"';
  const delimiter = text.startsWith(quote.repeat(3), state.position) ? quote.repeat(3) : quote;
  let index = state.position + delimiter.length;
  let value = '';

  if (delimiter.length === 3 && text[index] === '\n') {
    index += 1;
  }

  while (!text.startsWith(delimiter, index)) {
    if (index >= text.length || (delimiter.length === 1 && text[index] === '\n')) {
      fail({ message: 'unterminated string', state });
    }

    if (quote === '"' && text[index] === '\\') {
      const { length, read } = readEscape({ index, text });

      value += read;
      index += length;
    } else {
      value += text[index];
      index += 1;
    }
  }

  state.position = index + delimiter.length;

  return value;
}

/**
 * Decode the escape at `index` of a basic string.
 * @param {{ index: number, text: string }} input
 * @returns {{ length: number, read: string }}
 */
function readEscape({ index, text }) {
  const letter = text[index + 1] ?? '';

  if (letter === 'u' || letter === 'U') {
    const digits = letter === 'u' ? 4 : 8;

    return { length: 2 + digits, read: String.fromCodePoint(Number.parseInt(text.slice(index + 2, index + 2 + digits), 16)) };
  }

  if (letter === '\n') {
    const rest = /^\\\n\s*/u.exec(text.slice(index)) ?? ['\\\n'];

    return { length: rest[0].length, read: '' };
  }

  return { length: 2, read: ESCAPES.get(letter) ?? letter };
}

/**
 * Read a `#` comment up to the end of its line, and return its text without `#`.
 * @param {{ state: ParseState }} input
 * @returns {string}
 */
function readComment({ state }) {
  const newline = state.text.indexOf('\n', state.position);
  const end = newline === -1 ? state.text.length : newline;
  const comment = state.text.slice(state.position + 1, end).trim();

  state.position = end;

  return comment;
}

/**
 * Require the text `value` next, after spaces.
 * @param {{ state: ParseState, value: string }} input
 */
function expect({ state, value }) {
  skipSpaces({ state });

  if (!state.text.startsWith(value, state.position)) {
    fail({ message: `expected \`${value}\``, state });
  }

  state.position += value.length;
}

/**
 * Require that only spaces and a comment remain on the line.
 * @param {{ state: ParseState }} input
 */
function endLine({ state }) {
  skipSpaces({ state });

  if (state.text[state.position] === '#') {
    readComment({ state });
  }

  const character = state.text[state.position];

  if (character !== undefined && character !== '\n' && character !== '\r') {
    fail({ message: 'unexpected text after a value', state });
  }
}

/** @param {{ state: ParseState }} input */
function skipSpaces({ state }) {
  while (state.text[state.position] === ' ' || state.text[state.position] === '\t') {
    state.position += 1;
  }
}

/**
 * Skip spaces, line ends and comments, as an array allows between its values.
 * @param {{ state: ParseState }} input
 */
function skipBlanks({ state }) {
  for (;;) {
    skipSpaces({ state });
    const character = state.text[state.position];

    if (character === '#') {
      readComment({ state });
    } else if (character === '\n' || character === '\r') {
      state.position += 1;
    } else {
      return;
    }
  }
}

/**
 * Stop with a located error.
 * @param {{ message: string, state: ParseState }} input
 * @returns {never}
 */
function fail({ message, state }) {
  const line = state.text.slice(0, state.position).split('\n').length;

  throw new SourceError({ message: `${state.file}:${line}: ${message}`, offset: state.position });
}
