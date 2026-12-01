/** What the manifest checks share: the roots of a Cargo layout, their lint tables and the lines of keys. */
import { lookup } from './lib/index.mjs';

/**
 * One root: a workspace, or a package that no workspace holds. `lints` is the key of its lint
 * table, `members` the packages it holds.
 * @typedef {{ readonly folder: string, readonly lints: readonly string[], readonly manifest: import('./lib/read-manifest.mjs').Manifest, readonly members: readonly import('./lib/read-cargo.mjs').Package[] }} Root
 */

const DEPENDENCY_TABLES = ['build-dependencies', 'dependencies', 'dev-dependencies'];
const DENIED = new Set(['deny', 'forbid']);

/**
 * Every root of a Cargo layout.
 * @param {{ cargo: import('./lib/read-cargo.mjs').Cargo }} input
 * @returns {readonly Root[]}
 */
export function listRoots({ cargo }) {
  const workspaces = cargo.workspaces.map(({ folder, manifest, members }) => ({ folder, lints: ['workspace', 'lints'], manifest, members }));
  const standalone = cargo.standalone.map((found) => ({ folder: found.folder, lints: ['lints'], manifest: found.manifest, members: [found] }));

  return [...workspaces, ...standalone];
}

/**
 * The entry that sets `key`: the one whose key is `key`, or the longest one whose key starts it,
 * such as an inline table that holds it.
 * @param {{ key: readonly string[], manifest: import('./lib/read-manifest.mjs').Manifest }} input
 * @returns {import('./lib/read-manifest.mjs').Entry | undefined}
 */
export function findEntry({ key, manifest }) {
  const holders = manifest.entries.filter((entry) => entry.key.length <= key.length && entry.key.every((part, index) => part === key[index]));

  return holders.toSorted((left, right) => right.key.length - left.key.length)[0];
}

/**
 * The line of the entry that sets `key`, or of the header of the table that should hold it, or 1.
 * @param {{ key: readonly string[], manifest: import('./lib/read-manifest.mjs').Manifest }} input
 * @returns {number}
 */
export function lineOf({ key, manifest }) {
  const header = manifest.text.split('\n').findIndex((line) => line.trim() === `[${key.slice(0, -1).join('.')}]`);

  return findEntry({ key, manifest })?.line ?? (header === -1 ? 1 : header + 1);
}

/**
 * The level that a lint table entry sets: its text, or the `level` of an inline table.
 * @param {{ value: unknown }} input
 * @returns {string}
 */
export function readLevel({ value }) {
  const level = typeof value === 'string' ? value : lookup({ key: ['level'], value });

  return typeof level === 'string' ? level : '';
}

/**
 * Tell whether a lint table entry denies its lint or group.
 * @param {{ value: unknown }} input
 * @returns {boolean}
 */
export function isDenied({ value }) {
  return DENIED.has(readLevel({ value }));
}

/**
 * Every dependency a manifest declares, with the key of its entry: `[dependencies]`,
 * `[dev-dependencies]`, `[build-dependencies]` and their `[target.*]` forms.
 * @param {{ manifest: import('./lib/read-manifest.mjs').Manifest }} input
 * @returns {readonly { key: readonly string[], name: string, value: unknown }[]}
 */
export function listDependencies({ manifest }) {
  const targets = lookup({ key: ['target'], value: manifest.value });
  const tables = [...DEPENDENCY_TABLES.map((table) => [table]), ...Object.keys(isTable(targets) ? targets : {}).flatMap((target) => DEPENDENCY_TABLES.map((table) => ['target', target, table]))];

  return tables.flatMap((table) => {
    const entries = lookup({ key: table, value: manifest.value });

    return Object.entries(isTable(entries) ? entries : {}).map(([name, value]) => ({ key: [...table, name], name, value }));
  });
}

/**
 * Tell whether a value is a TOML table.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isTable(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}
