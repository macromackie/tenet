/** Find each test function whose body branches with `if`, `match`, a conditional expression, `and` or `or`. */
import { isTestPath, runCheck, walkStatements } from './lib/index.mjs';
import { findTests } from './test-functions.mjs';

const BRANCHES = new Set(['and', 'elif', 'if', 'or']);

/**
 * The first branching token in the body of a test, or undefined.
 * @param {{ definition: import('./lib/find-definitions.mjs').Definition, source: import('./lib/read-source.mjs').Source }} input
 * @returns {import('./lib/tokenize-source.mjs').Token | undefined}
 */
function findBranch({ definition, source }) {
  const { statement } = definition;
  const matches = [];

  walkStatements({ statements: statement.body, visit: ({ statement: inner }) => matches.push(...(inner.keyword === 'match' ? [inner] : [])) });

  for (const token of source.code.slice(statement.to)) {
    if (token.line > statement.endLine) {
      break;
    }

    if ((token.kind === 'name' && BRANCHES.has(token.value)) || matches.some((found) => source.code[found.from] === token)) {
      return token;
    }
  }

  return undefined;
}

/**
 * The branching tests of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  return findTests({ source }).flatMap((definition) => {
    const branch = findBranch({ definition, source });

    return branch === undefined ? [] : [{ label: `this test branches with \`${branch.value}\`; write one test per case, or parametrize`, offset: branch.start }];
  });
}

await runCheck({ inspect, skip: (file) => !isTestPath({ file }) });
