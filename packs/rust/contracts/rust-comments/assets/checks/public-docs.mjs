/** Find each `pub` item of a library crate that has no doc comment. */
import { findItems, findModuleFile, findPackage, findTestSpans, isInSpans, joinPath, readCargo, readSource, readTestFiles, runCheck, skipUnreadable } from './lib/index.mjs';

const DOCUMENTED = new Set(['const', 'enum', 'fn', 'mod', 'static', 'struct', 'trait', 'type', 'union']);

/** @typedef {import('./lib/find-items.mjs').Item} Item */

/**
 * The items around `item`, from its parent outwards.
 * @param {{ item: Item, items: readonly Item[] }} input
 * @returns {readonly Item[]}
 */
function listAncestors({ item, items }) {
  const ancestors = [];

  for (let parent = items[item.parent]; parent !== undefined; parent = items[parent.parent]) {
    ancestors.push(parent);
  }

  return ancestors;
}

/**
 * Tell whether a `mod name;` declaration is documented at the top of its file with `//!`. A
 * module file that cannot be read is skipped, and its declaration counts as documented.
 * @param {{ ancestors: readonly Item[], item: Item, scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<boolean>}
 */
async function hasModuleDoc({ ancestors, item, scope, source }) {
  const file = findModuleFile({ ancestors: ancestors.map((parent) => parent.name).toReversed(), file: source.path, name: item.name, scope });

  if (file === undefined) {
    return false;
  }

  const child = await skipUnreadable({ file, read: () => readSource({ file, scope }) });

  return child === undefined || child.tokens[0]?.doc === 'inner';
}

/**
 * Tell whether an item has a doc comment: an outer one, a `#[doc]` attribute, or for a module
 * an inner one at the top of its body or file.
 * @param {{ items: readonly Item[], item: Item, scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<boolean>}
 */
async function hasDoc({ item, items, scope, source }) {
  if (item.docs.length > 0 || item.attributes.some((attribute) => attribute.name === 'doc')) {
    return true;
  }

  if (item.kind !== 'mod') {
    return false;
  }

  if (item.body !== -1) {
    const open = source.code[item.body]?.end ?? 0;

    return source.tokens.find((token) => token.start >= open)?.doc === 'inner';
  }

  return hasModuleDoc({ ancestors: listAncestors({ item, items }).filter((parent) => parent.kind === 'mod'), item, scope, source });
}

/**
 * The undocumented public items of one library source.
 * @param {{ scope: string, source: import('./lib/read-source.mjs').Source }} input
 * @returns {Promise<readonly import('./lib/run-check.mjs').Violation[]>}
 */
async function inspect({ scope, source }) {
  const found = findPackage({ file: source.path, packages: (await readCargo({ scope })).packages });
  const src = joinPath({ folder: found?.folder ?? '', relative: 'src/' });
  const library = found !== undefined && found.library !== '' && source.path.startsWith(src) && !source.path.startsWith(`${src}bin/`) && source.path !== `${src}main.rs`;
  const items = library && !(await readTestFiles({ scope }))(source.path) ? findItems({ source }) : [];
  const spans = findTestSpans({ items });
  const violations = [];

  for (const item of items) {
    const exported = item.kind === 'macro_rules' ? item.attributes.some((attribute) => attribute.name === 'macro_export') : item.visibility === 'pub' && DOCUMENTED.has(item.kind);
    const local = listAncestors({ item, items }).some((parent) => parent.kind === 'fn');

    if (exported && !local && !isInSpans({ index: item.keyword, spans }) && !(await hasDoc({ item, items, scope, source }))) {
      violations.push({ label: `the public ${item.kind} \`${item.name}\` has no doc comment`, offset: source.code[item.keyword]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
