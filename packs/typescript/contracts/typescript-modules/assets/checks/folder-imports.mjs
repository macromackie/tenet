/** Find each relative import that reaches into another folder past its `index.ts`. */
import path from 'node:path';
import { isEntryPoint, readStatements } from './module-statements.mjs';
import { CONFIG_FILE, listSpecifiers, resolveRelative } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

const SOURCE = /\.(?:ts|tsx|mts|cts)$/u;

/**
 * Tell whether an import from `file` of `target` passes through the entry point of the first
 * folder it enters. A target in the importer's own folder or in a folder that contains it passes.
 * An entry point may reach into the folders below it, and a hidden folder such as `.source` is
 * generated, not a source folder.
 * @param {{ file: string, target: string }} input
 * @returns {boolean}
 */
function passesEntryPoint({ file, target }) {
  const from = path.posix.dirname(file).split('/');
  const to = path.posix.dirname(target).split('/');
  let shared = 0;

  while (shared < from.length && shared < to.length && from[shared] === to[shared]) {
    shared += 1;
  }

  const isOwnTree = shared === from.length && isEntryPoint({ file });
  const isHidden = to.slice(shared).some((folder) => folder.startsWith('.'));

  return shared === to.length || isOwnTree || isHidden || (to.length === shared + 1 && isEntryPoint({ file: target }));
}

/**
 * The imports in one source that reach past another folder's entry point.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];
  const statements = readStatements({ source });

  for (const { offset, specifier } of listSpecifiers({ source })) {
    const target = resolveRelative({ file: source.path, specifier });
    const isStatement = statements.some((statement) => statement.kind !== 'other' && statement.specifier === specifier);

    if (target !== undefined && isStatement && SOURCE.test(target) && !passesEntryPoint({ file: source.path, target })) {
      violations.push({ label: `'${specifier}' reaches into another folder; import from that folder's \`index.ts\``, offset });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
