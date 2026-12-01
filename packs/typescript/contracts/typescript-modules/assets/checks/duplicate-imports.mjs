/** Find each module specifier that more than one import statement names. */
import { readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The repeated imports in one source, at the second and later statements.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const seen = new Set();
  const violations = [];

  for (const statement of readStatements({ source }).filter((entry) => entry.kind === 'import')) {
    if (seen.has(statement.specifier)) {
      violations.push({ label: `'${statement.specifier}' is imported again here; import all its names in one statement`, offset: statement.tokens[0]?.start ?? 0 });
    }

    seen.add(statement.specifier);
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
