/** Find each wildcard re-export `export * from`, which publishes every name of a module. */
import { readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The wildcard re-exports in one source. `export * as Name from` names its namespace and passes.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const statement of readStatements({ source }).filter((entry) => entry.kind === 'export-from')) {
    const values = statement.tokens.map((token) => token.value);
    const star = values[1] === 'type' ? 2 : 1;

    if (values[star] === '*' && values[star + 1] === 'from') {
      violations.push({ label: '`export *` publishes every name of the module; list the names', offset: statement.tokens[0]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
