/** Find each re-export outside an entry point: `export ... from`, or an export list that names an import. */
import { isEntryPoint, readImportedNames, readStatements } from './module-statements.mjs';
import { CONFIG_FILE } from './import-specifiers.mjs';
import { runCheck } from './lib/index.mjs';

/** Files that a framework loads by their default export: Next.js app routes and Storybook stories. */
const DEFAULT_LOADED = /(?:^|\/)app\/(?:.+\/)?(?:default|error|global-error|layout|loading|not-found|page|route|template)\.[cm]?[jt]sx?$|\.stories\.[jt]sx?$/u;

/**
 * The re-exports in one source that is not an entry point.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  if (isEntryPoint({ file: source.path })) {
    return [];
  }

  const statements = readStatements({ source });
  const imported = new Set(statements.filter((statement) => statement.kind === 'import').flatMap((statement) => readImportedNames({ statement }).names.map((name) => name.local)));
  const violations = [];

  for (const statement of statements) {
    const [head, second] = statement.tokens;
    const list = statement.kind === 'other' && head?.value === 'export' && second?.value === '{';
    const names = list ? statement.tokens.filter((token, index) => token.kind === 'identifier' && imported.has(token.value) && statement.tokens[index - 1]?.value !== 'as') : [];

    if (statement.kind === 'export-from' || names.length > 0) {
      violations.push({ label: 'only an entry point re-exports; import from the module that declares the name', offset: head?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => CONFIG_FILE.test(file) || DEFAULT_LOADED.test(file) });
