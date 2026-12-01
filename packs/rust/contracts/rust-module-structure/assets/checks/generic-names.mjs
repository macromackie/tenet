/**
 * Find each module named `helpers`, `common`, `misc` or `utils`, and each item named with one generic word.
 * Items of a trait `impl` are left out: the trait chose their names.
 */
import path from 'node:path';
import { findItems, runCheck } from './lib/index.mjs';

const MODULES = ['common', 'helpers', 'misc', 'utils'];
const GENERIC = new Set([...MODULES, 'data', 'helper', 'info', 'item', 'items', 'manager', 'obj', 'object', 'stuff', 'thing', 'things', 'util']);
const ROOTS = new Set(['lib', 'main']);
const UNNAMED = new Set(['extern', 'extern crate', 'impl', 'use']);

/**
 * The module a file holds: its stem, or its folder for `mod.rs`.
 * @param {{ file: string }} input
 * @returns {string}
 */
function readModuleName({ file }) {
  const parts = file.split('/');
  const stem = path.basename(file, '.rs');

  return stem === 'mod' ? (parts.at(-2) ?? '') : stem;
}

/**
 * The generic module file name and the generic item names of one source.
 * @param {{ source: import('./lib/read-source.mjs').Source }} input
 * @returns {readonly import('./lib/run-check.mjs').Violation[]}
 */
function inspect({ source }) {
  const violations = [];
  const module = readModuleName({ file: source.path });

  if (!ROOTS.has(module) && GENERIC.has(module.toLowerCase())) {
    violations.push({ label: `the module \`${module}\` has a generic name; name it for its job`, offset: 0 });
  }

  const items = findItems({ source });

  for (const item of items) {
    const outOfLine = item.kind === 'mod' && item.body === -1;
    const required = (items[item.parent]?.trait ?? '') !== '';

    if (!UNNAMED.has(item.kind) && !outOfLine && !required && GENERIC.has(item.name.replace(/^r#/u, '').toLowerCase())) {
      violations.push({ label: `\`${item.kind} ${item.name}\` has a generic name; name it for what it is`, offset: source.code[item.keyword + 1]?.start ?? 0 });
    }
  }

  return violations;
}

await runCheck({ inspect });
