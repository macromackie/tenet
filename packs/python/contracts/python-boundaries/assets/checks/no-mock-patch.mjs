/** Find each test use of `unittest.mock.patch` (including `patch.object`, `patch.dict`, `patch.multiple`). */
import { findImports, isTestPath, runCheck } from './lib/index.mjs';

const PATCH_SUBMETHODS = new Set(['dict', 'multiple', 'object']);

/**
 * Tell whether the token chain starting at `at` invokes `patch(...)` or `patch.<submethod>(...)`.
 * @param {{ at: number, code: readonly import('./lib/tokenize-source.mjs').Token[] }} input
 * @returns {boolean}
 */
function isPatchInvocation({ at, code }) {
  if (code[at + 1]?.value === '(') {
    return true;
  }

  return (
    code[at + 1]?.value === '.' &&
    PATCH_SUBMETHODS.has(code[at + 2]?.value ?? '') &&
    code[at + 3]?.value === '('
  );
}

/**
 * Find every `unittest.mock.patch` decorator or call in one test source while allowing matchers such as `ANY`.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const { code } = source;
  const imports = findImports({ source });
  const patchAliases = new Set();
  const mockModules = new Set();
  let hasUnittest = false;

  for (const entry of imports) {
    if ((entry.module === 'unittest.mock' || entry.module === 'mock') && entry.name === 'patch') {
      patchAliases.add(entry.bound);
    } else if (entry.module === 'unittest' && entry.name === 'mock') {
      mockModules.add(entry.bound);
    } else if ((entry.module === 'unittest.mock' || entry.module === 'mock') && entry.name === '') {
      if (entry.bound !== 'unittest') {
        mockModules.add(entry.bound);
      } else {
        hasUnittest = true;
      }
    } else if (entry.module === 'unittest' && entry.name === '') {
      hasUnittest = true;
    }
  }

  const violations = [];

  for (const [index, token] of code.entries()) {
    if (token.kind !== 'name' || code[index - 1]?.value === '.') {
      continue;
    }

    if (patchAliases.has(token.value) && isPatchInvocation({ at: index, code })) {
      violations.push({ label: 'do not patch with `unittest.mock.patch`; inject a fake implementation of the abstract type instead', offset: token.start });
    } else if (mockModules.has(token.value) && code[index + 1]?.value === '.' && code[index + 2]?.value === 'patch' && isPatchInvocation({ at: index + 2, code })) {
      violations.push({ label: 'do not patch with `unittest.mock.patch`; inject a fake implementation of the abstract type instead', offset: token.start });
    } else if (
      hasUnittest &&
      token.value === 'unittest' &&
      code[index + 1]?.value === '.' &&
      code[index + 2]?.value === 'mock' &&
      code[index + 3]?.value === '.' &&
      code[index + 4]?.value === 'patch' &&
      isPatchInvocation({ at: index + 4, code })
    ) {
      violations.push({ label: 'do not patch with `unittest.mock.patch`; inject a fake implementation of the abstract type instead', offset: token.start });
    }
  }

  return violations;
}

await runCheck({ inspect, skip: (file) => !isTestPath({ file }) });
