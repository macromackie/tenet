/** Find each file that imports more than 10 distinct modules. */
import { readStatements } from './module-statements.mjs';
import { CONFIG_FILE, listSpecifiers } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

const MAX_MODULES = 10;

/**
 * The finding for one source that imports too many modules, at its first import.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const reexported = new Set(readStatements({ source }).filter((statement) => statement.kind === 'export-from').map((statement) => statement.specifier));
  const specifiers = listSpecifiers({ source }).filter((entry) => !reexported.has(entry.specifier));
  const modules = new Set(specifiers.map((entry) => entry.specifier));

  if (modules.size <= MAX_MODULES) {
    return [];
  }

  return [{ label: `this file imports ${modules.size} modules; keep it to ${MAX_MODULES} by splitting it`, offset: specifiers[0]?.offset ?? 0 }];
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
