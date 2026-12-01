import { walkStatements } from './walk-statements.mjs';

/**
 * One name an import binds. `module` is the dotted module without leading dots and `level` the
 * number of those dots. `name` is the imported member of a `from` import, or `''` for a plain
 * `import`. `bound` is the local name: the alias, the member, or a plain import's first part.
 * @typedef {{ readonly bound: string, readonly level: number, readonly module: string, readonly name: string, readonly offset: number }} ImportBinding
 */

/** @typedef {{ readonly source: import('./read-source.mjs').Source }} FindImportsInput */

/**
 * Every name bound by an `import` or `from` statement of a source, at any depth.
 * @param {FindImportsInput} input The source.
 * @returns {readonly ImportBinding[]} The bindings in source order.
 */
export function findImports({ source }) {
  const bindings = [];

  walkStatements({
    statements: source.statements,
    visit: ({ statement }) => {
      if (statement.keyword === 'import' || statement.keyword === 'from') {
        bindings.push(...readBindings({ code: source.code, statement }));
      }
    },
  });

  return bindings;
}

/**
 * The bindings of one import statement.
 * @param {{ code: readonly import('./tokenize-source.mjs').Token[], statement: import('./read-statements.mjs').Statement }} input
 * @returns {readonly ImportBinding[]}
 */
function readBindings({ code, statement }) {
  const words = code.slice(statement.from, statement.to).filter((token) => !['(', ')'].includes(token.value));
  const isFrom = statement.keyword === 'from';
  const split = isFrom ? words.findIndex((token) => token.value === 'import') : 0;
  const path = isFrom ? words.slice(1, split).map((token) => token.value).join('') : '';
  const level = path.length - path.replace(/^\.+/u, '').length;
  const groups = [[]];

  for (const token of words.slice(split + 1)) {
    if (token.value === ',') {
      groups.push([]);
    } else {
      groups.at(-1)?.push(token);
    }
  }

  return groups.filter((group) => group.length > 0).map((group) => {
    const alias = group.findIndex((token) => token.value === 'as');
    const dotted = group.slice(0, alias === -1 ? group.length : alias).map((token) => token.value).join('');
    const local = alias === -1 ? '' : (group[alias + 1]?.value ?? '');
    const bound = local || (isFrom ? dotted : (dotted.split('.')[0] ?? ''));

    return { bound, level, module: isFrom ? path.slice(level) : dotted, name: isFrom ? dotted : '', offset: group[0]?.start ?? 0 };
  });
}
