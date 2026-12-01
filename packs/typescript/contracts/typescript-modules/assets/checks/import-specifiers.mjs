/** The module specifiers that a source names, type-only imports included. */

/**
 * A module specifier written as a string literal, and the token that holds it.
 * @typedef {{ readonly offset: number, readonly specifier: string }} Specifier
 */

/** Files that a tool loads by a fixed name and that must export a default, such as `vite.config.ts`. */
export const CONFIG_FILE = /\.config\.[cm]?ts$/u;

/**
 * Every specifier in `import ... from`, `export ... from`, `import '...'` and `import('...')`,
 * read from the source with its types.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Specifier[]}
 */
export function listSpecifiers({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const specifiers = [];

  for (const [index, token] of tokens.entries()) {
    const member = tokens[index - 1]?.value === '.';
    const next = tokens[index + 1];
    const afterParen = tokens[index + 2];
    let literal;

    if (token.kind === 'identifier' && !member && (token.value === 'from' || token.value === 'import') && next?.kind === 'string') {
      literal = next;
    } else if (token.value === 'import' && !member && next?.value === '(' && afterParen?.kind === 'string') {
      literal = afterParen;
    }

    if (literal !== undefined) {
      specifiers.push({ offset: literal.start, specifier: literal.value.slice(1, -1) });
    }
  }

  return specifiers;
}

/**
 * The file a relative specifier names, relative to the scope, or undefined for a package.
 * A query or fragment, such as `?raw`, is not part of the file name.
 * @param {{ file: string, specifier: string }} input
 * @returns {string | undefined}
 */
export function resolveRelative({ file, specifier }) {
  if (!specifier.startsWith('./') && !specifier.startsWith('../')) {
    return;
  }

  const bare = specifier.replace(/[?#].*$/u, '');
  const parts = file.split('/').slice(0, -1);

  for (const part of bare.split('/')) {
    if (part === '..') {
      parts.pop();
    } else if (part !== '.' && part !== '') {
      parts.push(part);
    }
  }

  return parts.join('/');
}
