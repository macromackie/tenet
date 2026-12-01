/** Find production code that asks whether it runs under test. */
import { isTestPath, readStringBody, runCheck, walkStatements } from './lib/index.mjs';

const FRAMEWORKS = new Set(['_pytest', 'nose', 'nose2', 'pytest', 'unittest']);

/**
 * The tokens of a statement that look for a test framework in `sys.modules`.
 * @param {{ source: import('./lib/read-source.mjs').Source, statement: import('./lib/read-statements.mjs').Statement }} input
 * @returns {readonly import('./lib/tokenize-source.mjs').Token[]}
 */
function findModuleProbes({ source, statement }) {
  const tokens = source.code.slice(statement.from, statement.to);
  const readsModules = tokens.some((token, index) => token.value === 'sys' && tokens[index + 1]?.value === '.' && tokens[index + 2]?.value === 'modules');

  return readsModules ? tokens.filter((token) => token.kind === 'string' && FRAMEWORKS.has(readStringBody({ token }))) : [];
}

/**
 * The test detections of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const found = source.code.filter((token) => (token.kind === 'string' || token.kind === 'name') && token.value.includes('PYTEST_CURRENT_TEST'));

  walkStatements({ statements: source.statements, visit: ({ statement }) => found.push(...findModuleProbes({ source, statement })) });

  return found.map((token) => ({ label: 'production code asks whether it runs under test here; inject the difference instead', offset: token.start }));
}

await runCheck({ inspect, skip: (file) => isTestPath({ file }) });
