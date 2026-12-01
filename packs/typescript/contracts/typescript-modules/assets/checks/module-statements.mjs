/** The top-level statements of a source with their types, and what its import and export statements name. */
import { builtinModules } from 'node:module';
import { matchBrackets, splitStatements } from './lib/index.mjs';

/** @typedef {import('./lib/tokenize-source.mjs').Token} Token */

/**
 * One top-level statement, with its tokens. `kind` is `import` for an import statement,
 * `export-from` for `export ... from`, and `other` for every other statement.
 * @typedef {{ readonly kind: 'export-from' | 'import' | 'other', readonly specifier: string, readonly tokens: readonly Token[] }} ModuleStatement
 */

/**
 * One name an import statement binds. `local` is the name in this file.
 * @typedef {{ readonly inlineType: boolean, readonly local: string, readonly style: 'default' | 'named' | 'namespace' }} ImportedName
 */

const ENTRY_POINT = /^index\.(?:ts|tsx|mts|cts)$/u;

/**
 * Tell whether a file is an entry point, named `index` with a TypeScript extension.
 * @param {{ file: string }} input
 * @returns {boolean}
 */
export function isEntryPoint({ file }) {
  return ENTRY_POINT.test(file.split('/').at(-1) ?? '');
}

/**
 * Tell whether a specifier names a module built into Node, with or without `node:`.
 * @param {{ specifier: string }} input
 * @returns {boolean}
 */
export function isBuiltin({ specifier }) {
  return specifier.startsWith('node:') || builtinModules.includes(specifier.split('/')[0] ?? '');
}

/**
 * The top-level statements of a source, types included, comments left out.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly ModuleStatement[]}
 */
export function readStatements({ source }) {
  const tokens = source.tokens.filter((token) => token.kind !== 'comment');
  const partners = matchBrackets({ tokens });
  const statements = splitStatements({ code: tokens, end: tokens.length, partners, start: 0, text: source.text });

  return statements.map((statement) => {
    const own = tokens.slice(statement.start, statement.end);
    const [head, second] = own;
    const fromAt = own.findIndex((token, index) => token.value === 'from' && own[index + 1]?.kind === 'string');
    const isImport = head?.value === 'import' && !['(', '.'].includes(second?.value ?? '');
    const specifierToken = isImport && second?.kind === 'string' ? second : own[fromAt + 1];
    const kind = isImport ? 'import' : head?.value === 'export' && fromAt !== -1 ? 'export-from' : 'other';

    return { kind, specifier: kind === 'other' ? '' : (specifierToken?.value.slice(1, -1) ?? ''), tokens: own };
  });
}

/**
 * The names an import statement binds, and whether the whole statement is `import type`.
 * @param {{ statement: ModuleStatement }} input
 * @returns {{ names: readonly ImportedName[], typeOnly: boolean }}
 */
export function readImportedNames({ statement }) {
  const { tokens } = statement;
  const typeOnly = tokens[1]?.value === 'type' && tokens[2]?.value !== ',' && tokens[2]?.value !== 'from';
  const names = [];
  let inList = false;

  for (const [index, token] of tokens.entries()) {
    const previous = tokens[index - 1]?.value ?? '';
    const next = tokens[index + 1]?.value ?? '';

    inList = (inList || token.value === '{') && token.value !== '}';

    if (token.kind !== 'identifier' || ['as', 'from', 'import', 'type'].includes(token.value) && next !== ',' && next !== '}') {
      continue;
    }

    if (inList && (next === ',' || next === '}')) {
      const start = tokens.slice(0, index).findLastIndex((entry) => entry.value === '{' || entry.value === ',');

      names.push({ inlineType: tokens[start + 1]?.value === 'type' && tokens[start + 2]?.kind === 'identifier' && start + 1 !== index, local: token.value, style: 'named' });
    } else if (!inList && previous === 'as' && tokens[index - 2]?.value === '*') {
      names.push({ inlineType: false, local: token.value, style: 'namespace' });
    } else if (!inList && (next === ',' || next === 'from') && ['import', 'type'].includes(previous)) {
      names.push({ inlineType: false, local: token.value, style: 'default' });
    }
  }

  return { names, typeOnly };
}
