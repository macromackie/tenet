/** @typedef {{ readonly file: string }} IsTestPathInput */

const TEST_FOLDERS = new Set(['test', 'tests']);
const TEST_FILE = /^(?:test_.*|.*_test|conftest)\.py$/u;

/**
 * Tell whether a file is test code: a file named `test_*.py`, `*_test.py` or `conftest.py`,
 * or any file under a folder named `test` or `tests`.
 * @param {IsTestPathInput} input The path relative to the scope, with `/` separators.
 * @returns {boolean} True for test code.
 */
export function isTestPath({ file }) {
  const parts = file.split('/');

  return TEST_FILE.test(parts.at(-1) ?? '') || parts.slice(0, -1).some((part) => TEST_FOLDERS.has(part));
}
