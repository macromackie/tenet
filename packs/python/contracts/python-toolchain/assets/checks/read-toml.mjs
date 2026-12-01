/**
 * A small TOML reader for the settings files this contract checks. It reads tables, arrays of
 * tables, dotted keys, inline tables, arrays, strings of all four kinds, and comments with their
 * lines. Values other than strings, arrays and tables are kept as their text.
 */

/**
 * One value. A string has `value`, an array has `items`, a table has `entries`.
 * @typedef {{ readonly endLine: number, readonly items: readonly TomlNode[], readonly line: number, readonly type: 'array' | 'other' | 'string' | 'table', readonly value: string }} TomlNode
 */

/**
 * One key and its value, with the full path of the key from the root of the file. A key inside an
 * inline table is listed on its own too, under its longer path.
 * @typedef {{ readonly line: number, readonly node: TomlNode, readonly path: readonly string[] }} TomlEntry
 */

/**
 * @typedef {{ readonly comments: ReadonlyMap<number, { readonly alone: boolean, readonly text: string }>, readonly entries: readonly TomlEntry[], readonly sections: readonly (readonly string[])[] }} Toml
 */

const PUNCTUATION = new Set(['[', ']', '{', '}', '=', ',', '.']);

/**
 * Split a TOML text into tokens and comments.
 * @param {{ text: string }} input
 * @returns {{ comments: Map<number, { alone: boolean, text: string }>, tokens: { kind: 'bare' | 'newline' | 'punctuation' | 'string', line: number, value: string }[] }}
 */
function tokenize({ text }) {
  const tokens = [];
  const comments = new Map();
  let line = 1;
  let index = 0;
  let busy = false;

  while (index < text.length) {
    const char = text[index] ?? '';
    const triple = text.slice(index, index + 3);

    if (char === '\n') {
      tokens.push({ kind: 'newline', line, value: '\n' });
      line += 1;
      busy = false;
      index += 1;
    } else if (char === ' ' || char === '\t' || char === '\r') {
      index += 1;
    } else if (char === '#') {
      const end = text.indexOf('\n', index);
      const stop = end === -1 ? text.length : end;

      comments.set(line, { alone: !busy, text: text.slice(index + 1, stop).trim() });
      index = stop;
    } else if (char === '"' || char === "'") {
      const quote = triple === char.repeat(3) ? char.repeat(3) : char;
      const start = index + quote.length;
      let position = start;

      while (position < text.length && text.slice(position, position + quote.length) !== quote) {
        position += char === '"' && text[position] === '\\' ? 2 : 1;
      }

      const value = text.slice(start, position);

      tokens.push({ kind: 'string', line, value });
      line += value.split('\n').length - 1;
      busy = true;
      index = position + quote.length;
    } else if (PUNCTUATION.has(char)) {
      tokens.push({ kind: 'punctuation', line, value: char });
      busy = true;
      index += 1;
    } else {
      const start = index;

      while (index < text.length && !' \t\r\n#"\''.includes(text[index] ?? '') && !PUNCTUATION.has(text[index] ?? '')) {
        index += 1;
      }

      tokens.push({ kind: 'bare', line, value: text.slice(start, index) });
      busy = true;
    }
  }

  return { comments, tokens };
}

/**
 * Read a TOML text.
 * @param {{ text: string }} input
 * @returns {Toml}
 */
export function readToml({ text }) {
  const { comments, tokens } = tokenize({ text });
  const entries = [];
  const sections = [];
  let position = 0;
  let section = [];

  const peek = () => tokens[position];
  const skipNewlines = () => {
    while (peek()?.kind === 'newline') {
      position += 1;
    }
  };

  /** Read a dotted key up to a closing token, as parts. */
  const readKey = () => {
    const parts = [];

    while (peek() !== undefined && peek()?.kind !== 'newline' && !(peek()?.kind === 'punctuation' && ['=', ']'].includes(peek()?.value ?? ''))) {
      const token = tokens[position];

      position += 1;

      if (token?.kind === 'bare' || token?.kind === 'string') {
        parts.push(token.value);
      }
    }

    return parts;
  };

  /** Read one value and record the keys of an inline table. */
  const readValue = ({ path }) => {
    const token = peek();
    const line = token?.line ?? 0;

    position += 1;

    if (token?.kind === 'string') {
      return { endLine: line, items: [], line, type: 'string', value: token.value };
    }

    if (token?.value === '[') {
      const items = [];

      for (skipNewlines(); position < tokens.length && peek()?.value !== ']'; skipNewlines()) {
        items.push(readValue({ path: [...path, String(items.length)] }));
        skipNewlines();

        if (peek()?.value === ',') {
          position += 1;
        }
      }

      const endLine = peek()?.line ?? line;

      position += 1;

      return { endLine, items, line, type: 'array', value: '' };
    }

    if (token?.value === '{') {
      while (position < tokens.length && peek()?.value !== '}') {
        readPair({ base: path });

        if (peek()?.value === ',') {
          position += 1;
        }
      }

      const endLine = peek()?.line ?? line;

      position += 1;

      return { endLine, items: [], line, type: 'table', value: '' };
    }

    return { endLine: line, items: [], line, type: 'other', value: token?.value ?? '' };
  };

  /** Read `key = value` and record it, and what an inline table inside it holds. */
  const readPair = ({ base }) => {
    const line = peek()?.line ?? 0;
    const key = readKey();

    position += 1;

    const path = [...base, ...key];
    const index = entries.length;

    entries.push({ line, node: { endLine: line, items: [], line, type: 'other', value: '' }, path });
    entries[index] = { line, node: readValue({ path }), path };
  };

  for (skipNewlines(); position < tokens.length; skipNewlines()) {
    if (peek()?.value === '[') {
      position += 1;

      const array = peek()?.value === '[';

      position += array ? 1 : 0;
      section = readKey();
      sections.push(section);

      while (position < tokens.length && peek()?.kind !== 'newline') {
        position += 1;
      }
    } else {
      readPair({ base: section });
    }
  }

  return { comments, entries, sections };
}

/**
 * The entries whose key path is exactly `path`, given as a dotted string such as `tool.ruff.lint.select`.
 * @param {{ path: string, toml: Toml }} input
 * @returns {readonly TomlEntry[]}
 */
export function findEntries({ path, toml }) {
  return toml.entries.filter((entry) => entry.path.join('.') === path);
}
