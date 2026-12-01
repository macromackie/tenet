/** Find each default or namespace import of a module built into Node. */
import { isBuiltin, readImportedNames, readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/**
 * The built-in imports in one source that do not name what they use.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];

  for (const statement of readStatements({ source }).filter((entry) => entry.kind === 'import' && isBuiltin(entry))) {
    const whole = readImportedNames({ statement }).names.find((name) => name.style !== 'named');

    if (whole !== undefined) {
      violations.push({ label: `'${statement.specifier}' is imported whole as \`${whole.local}\`; import the names this file uses`, offset: statement.tokens[0]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) });
