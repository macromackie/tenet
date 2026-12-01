/** Tell test code from production code, by path and by `#[test]` and `#[cfg(test)]` items. */
import { findItems } from './find-items.mjs';
import { findModuleFile, readModuleFolder } from './find-module-file.mjs';
import { walkFiles } from './list-files.mjs';
import { readSources } from './skip-unreadable.mjs';

/** @typedef {{ readonly items: readonly import('./find-items.mjs').Item[] }} FindTestSpansInput */

const TEST_FOLDERS = new Set(['benches', 'tests']);
const CFG_TEST = /^cfg\s*\(\s*(?:test|all\s*\(.*\btest\b.*\))\s*\)$/su;

/**
 * Tell whether a file is test code by its path: it sits under a `tests` or `benches` folder.
 * @param {{ file: string }} input The path relative to the scope.
 * @returns {boolean}
 */
export function isTestPath({ file }) {
  return file.split('/').slice(0, -1).some((part) => TEST_FOLDERS.has(part));
}

/**
 * Tell whether an item is a test, or holds tests: it has `#[test]`, an attribute whose path
 * ends in `::test` such as `#[tokio::test]`, or `#[cfg(test)]`.
 * @param {{ item: import('./find-items.mjs').Item }} input
 * @returns {boolean}
 */
export function isTestItem({ item }) {
  return item.attributes.some(({ name, text }) => name === 'test' || name.endsWith('::test') || (name === 'cfg' && CFG_TEST.test(text.trim())));
}

/**
 * The spans of test code in a source, as `[first, end]` pairs of indexes into `source.code`.
 * @param {FindTestSpansInput} input The items of the source.
 * @returns {readonly (readonly [number, number])[]} The spans.
 */
export function findTestSpans({ items }) {
  return items.filter((item) => isTestItem({ item })).map((item) => /** @type {const} */ ([item.first, item.end]));
}

/**
 * Tell whether the code token at `index` lies in one of the spans.
 * @param {{ index: number, spans: readonly (readonly [number, number])[] }} input
 * @returns {boolean}
 */
export function isInSpans({ index, spans }) {
  return spans.some(([first, end]) => index >= first && index <= end);
}

/** @type {Map<string, Promise<(file: string) => boolean>>} */
const TEST_FILES = new Map();

/**
 * A test that tells whether a file of the scope is test code: under `tests` or `benches`, or the
 * file of a module declared with `#[cfg(test)]`, such as `src/parser/tests.rs`, or below one.
 * The scope is read once per process, as context: every source file, whatever `TENET_FILES` lists.
 * @param {{ scope: string }} input The scope folder.
 * @returns {Promise<(file: string) => boolean>}
 */
export async function readTestFiles({ scope }) {
  const known = TEST_FILES.get(scope) ?? listTestModules({ scope });

  TEST_FILES.set(scope, known);

  return known;
}

/**
 * Find the files of every `#[cfg(test)]` module declaration in the scope.
 * @param {{ scope: string }} input
 * @returns {Promise<(file: string) => boolean>}
 */
async function listTestModules({ scope }) {
  const files = new Set();

  for (const source of await readSources({ files: await walkFiles({ match: (file) => file.endsWith('.rs'), scope }), scope })) {
    const file = source.path;
    const items = findItems({ source });
    const spans = findTestSpans({ items });

    for (const item of items.filter((found) => found.kind === 'mod' && found.body === -1 && isInSpans({ index: found.keyword, spans }))) {
      const ancestors = [];

      for (let parent = items[item.parent]; parent !== undefined; parent = items[parent.parent]) {
        ancestors.unshift(parent.name);
      }

      const found = findModuleFile({ ancestors, file, name: item.name, scope });

      if (found !== undefined) {
        files.add(found);
      }
    }
  }

  const folders = [...files].map((file) => `${readModuleFolder({ file })}/`);

  return (file) => isTestPath({ file }) || files.has(file) || folders.some((folder) => file.startsWith(folder));
}
