/** The module specifiers a source names, the names it takes from each, and the names it exports. */

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * One name in a brace list: the name the other module exports, and the name it gets here.
 * @typedef {{ readonly alias: string, readonly name: string }} ListedName
 */

/**
 * One reference to a module. `names` is `'all'` for a namespace, a dynamic import, a `require`
 * and `export *`. `exported` is true for `export ... from`.
 * @typedef {{ readonly exported: boolean, readonly names: readonly ListedName[] | 'all', readonly offset: number, readonly specifier: string }} ModuleReference
 */

/**
 * One name a source exports, with where it is declared.
 * @typedef {{ readonly name: string, readonly offset: number }} ExportedName
 */

/**
 * The names in the brace list that opens at `open` in `tokens`. A leading `type` marks a type and is not a name.
 * @param {{ open: number, tokens: readonly Token[] }} input
 * @returns {readonly ListedName[]}
 */
function readBraceNames({ open, tokens }) {
  const names = [];
  let entry = [];

  for (const token of tokens.slice(open + 1)) {
    if (token.value === ',' || token.value === '}') {
      const words = entry.filter((part) => part.kind === 'identifier').map((part) => part.value);
      const typed = words[0] === 'type' && words.length > 1 && words[1] !== 'as';
      const [name, , alias] = typed ? words.slice(1) : words;

      if (name !== undefined) {
        names.push({ alias: alias ?? name, name });
      }

      entry = [];

      if (token.value === '}') {
        break;
      }
    } else {
      entry.push(token);
    }
  }

  return names;
}

/**
 * The code tokens of a source plus the types, without comments. Types matter here: an
 * `import type` names a module as much as any import.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly Token[]}
 */
function readTokens({ source }) {
  return source.tokens.filter((token) => token.kind !== 'comment');
}

/**
 * Tell whether a token can appear in the clause of an import or `export ... from`.
 * @param {{ token: Token | undefined }} input
 * @returns {boolean}
 */
function inClause({ token }) {
  return token !== undefined && (token.kind === 'identifier' || ['*', ',', '{', '}'].includes(token.value));
}

/**
 * Every import, `export ... from`, dynamic `import()` and `require()` of a source, in order.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly ModuleReference[]}
 */
export function readReferences({ source }) {
  const tokens = readTokens({ source });
  const references = [];

  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1]?.value ?? '';
    const next = tokens[index + 1]?.value ?? '';
    const isCall = (token.value === 'import' || token.value === 'require') && next === '(' && previous !== '.';

    if (isCall && tokens[index + 2]?.kind === 'string' && tokens[index + 3]?.value === ')') {
      references.push({ exported: false, names: 'all', offset: token.start, specifier: tokens[index + 2]?.value.slice(1, -1) ?? '' });
    } else if ((token.value === 'import' || token.value === 'export') && previous !== '.' && next !== '(') {
      let end = index + 1;

      while (inClause({ token: tokens[end] })) {
        end += 1;
      }

      const target = tokens[end];
      const sideEffect = token.value === 'import' && end === index + 1;

      if (target?.kind === 'string' && (sideEffect || tokens[end - 1]?.value === 'from')) {
        const clause = tokens.slice(index + 1, end - 1);
        const open = clause.findIndex((part) => part.value === '{');
        const whole = clause.some((part) => part.value === '*');
        const head = (open === -1 ? clause : clause.slice(0, open)).filter((part) => part.kind === 'identifier' && part.value !== 'type');
        const defaults = token.value === 'import' && !whole && head.length > 0 ? [{ alias: head[0]?.value ?? '', name: 'default' }] : [];
        const listed = open === -1 ? [] : readBraceNames({ open, tokens: clause });

        references.push({ exported: token.value === 'export', names: whole ? 'all' : [...defaults, ...listed], offset: token.start, specifier: target.value.slice(1, -1) });
      }
    }
  }

  return references;
}

const DECLARATIONS = new Set(['class', 'const', 'enum', 'function', 'interface', 'let', 'namespace', 'type', 'var']);
const MODIFIERS = new Set(['abstract', 'async', 'declare']);

/**
 * The names a source exports by name, apart from `export default`: declarations, local
 * `export { ... }` lists and the names of `export { ... } from`. `export *` adds none.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly ExportedName[]}
 */
export function readExports({ source }) {
  const tokens = readTokens({ source });
  const exported = [];

  for (const [index, token] of tokens.entries()) {
    if (token.value !== 'export' || tokens[index - 1]?.value === '.') {
      continue;
    }

    let at = index + 1;

    while (MODIFIERS.has(tokens[at]?.value ?? '')) {
      at += 1;
    }

    const head = tokens[at]?.value ?? '';

    if (head === 'default' || head === '*' || (head === 'type' && tokens[at + 1]?.value === '*')) {
      continue;
    }

    if (head === '{' || (head === 'type' && tokens[at + 1]?.value === '{')) {
      const open = head === '{' ? at : at + 1;

      exported.push(...readBraceNames({ open, tokens }).map((listed) => ({ name: listed.alias, offset: token.start })));
    } else if (DECLARATIONS.has(head)) {
      const name = tokens[at + 1];

      if (name?.kind === 'identifier') {
        exported.push({ name: name.value, offset: token.start });
      }
    }
  }

  return exported;
}
