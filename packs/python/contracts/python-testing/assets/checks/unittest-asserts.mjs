/** Find each `TestCase` subclass and each `self.assert...` or `self.fail` call in test code. */
import { findDefinitions, isTestPath, runCheck, splitArguments } from './lib/index.mjs';
import { readChains } from './read-chains.mjs';

/** The assertion methods of `TestCase`, all camel case, such as `assertEqual` and `fail`; `assert_clean` is a helper. */
const ASSERT_METHOD = /^self\.(?:assert(?:[A-Z]\w*|_)?|fail(?:[A-Z]\w*)?)$/u;

/**
 * The `TestCase` subclasses and assertion methods of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code, partners } = source;
  const violations = [];

  for (const definition of findDefinitions({ source }).filter((found) => found.kind === 'class' && found.open !== -1)) {
    const bases = splitArguments({ code, open: definition.open, partners }).map((part) => code[part.to - 1]?.value ?? '');

    if (bases.some((base) => base.endsWith('TestCase'))) {
      violations.push({ label: 'this class subclasses `TestCase`; write plain test functions with `assert`', offset: code[definition.name]?.start ?? 0 });
    }
  }

  for (const { chain, first, open } of readChains({ source })) {
    if (open !== -1 && ASSERT_METHOD.test(chain)) {
      violations.push({ label: `\`${chain}\` is a \`TestCase\` assertion; use \`assert\` or \`pytest.raises\``, offset: code[first]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !isTestPath({ file }) });
