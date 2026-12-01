/** Find each import statement out of order: built-in modules, packages, aliases, then relative paths, each sorted. */
import { isBuiltin, readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

const GROUPS = ['built-in module', 'package', 'alias', 'relative path'];

/**
 * The group of a specifier, as an index into `GROUPS`.
 * @param {{ specifier: string }} input
 * @returns {number}
 */
function readGroup({ specifier }) {
  if (isBuiltin({ specifier })) {
    return 0;
  }

  if (specifier.startsWith('.')) {
    return 3;
  }

  return ['#', '@/', '~/'].some((prefix) => specifier.startsWith(prefix)) ? 2 : 1;
}

/**
 * Tell whether an import statement only runs a module for its side effects, such as `import './global.css'`.
 * @param {{ statement: import('./module-statements.mjs').ModuleStatement }} input
 * @returns {boolean}
 */
function isSideEffect({ statement }) {
  return statement.tokens[1]?.kind === 'string';
}

/**
 * The first import statement in one source that breaks the order. An import for side effects runs where it stands, so
 * the imports on each side of it are sorted on their own.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const imports = readStatements({ source }).filter((statement) => statement.kind === 'import');

  for (const [index, statement] of imports.entries()) {
    const previous = imports[index - 1];

    if (previous === undefined || isSideEffect({ statement }) || isSideEffect({ statement: previous })) {
      continue;
    }

    const group = readGroup(statement);
    const before = readGroup(previous);
    const unsorted = group === before && statement.specifier < previous.specifier;

    if (group < before || unsorted) {
      const label = unsorted ? `'${statement.specifier}' sorts before '${previous.specifier}'` : `a ${GROUPS[group]} import comes before every ${GROUPS[before]} import`;

      return [{ label: `this import is out of order: ${label}`, offset: statement.tokens[0]?.start ?? 0 }];
    }
  }

  return [];
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
