/** What the dependency checks share: the dependencies of a manifest, and the sources of each package. */
import { findPackage, listSourceFiles, lookup, readCargo, readSource } from './lib/index.mjs';

const DEPENDENCY_TABLES = ['build-dependencies', 'dependencies', 'dev-dependencies'];

/**
 * Tell whether a value is a TOML table.
 * @param {unknown} value
 * @returns {value is Record<string, unknown>}
 */
export function isTable(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Every dependency a manifest declares, as the name code uses for it: the key with `-` as `_`.
 * `[dependencies]`, `[dev-dependencies]`, `[build-dependencies]` and their `[target.*]` forms count.
 * @param {{ manifest: import('./lib/read-manifest.mjs').Manifest }} input
 * @returns {readonly { key: readonly string[], name: string }[]}
 */
export function listDependencies({ manifest }) {
  const targets = lookup({ key: ['target'], value: manifest.value });
  const tables = [...DEPENDENCY_TABLES.map((table) => [table]), ...Object.keys(isTable(targets) ? targets : {}).flatMap((target) => DEPENDENCY_TABLES.map((table) => ['target', target, table]))];

  return tables.flatMap((table) => {
    const entries = lookup({ key: table, value: manifest.value });

    return Object.keys(isTable(entries) ? entries : {}).map((name) => ({ key: [...table, name], name: name.replaceAll('-', '_') }));
  });
}

/**
 * The line of the manifest entry for `key`, or of the first line that names its last part, or 1.
 * @param {{ key: readonly string[], manifest: import('./lib/read-manifest.mjs').Manifest }} input
 * @returns {number}
 */
export function lineOf({ key, manifest }) {
  const holders = manifest.entries.filter((entry) => entry.key.length <= key.length && entry.key.every((part, index) => part === key[index]));
  const entry = holders.toSorted((left, right) => right.key.length - left.key.length)[0];
  const name = key.at(-1) ?? '';
  const lines = manifest.text.split('\n');
  const header = lines.findIndex((line) => line.trimStart().startsWith('[') && line.includes('dependencies') && line.includes(name));
  const written = lines.findIndex((line) => line.trimStart().startsWith(name));

  return entry?.line ?? (header === -1 ? written + 1 || 1 : header + 1);
}

/**
 * Every package of the scope with its parsed source files: those whose deepest package is it.
 * @param {{ scope: string }} input
 * @returns {Promise<readonly { package: import('./lib/read-cargo.mjs').Package, sources: readonly import('./lib/read-source.mjs').Source[] }[]>}
 */
export async function readPackageSources({ scope }) {
  const { packages } = await readCargo({ scope });
  const files = await listSourceFiles({ scope });
  const found = [];

  for (const owner of packages) {
    const sources = [];

    for (const file of files.filter((name) => findPackage({ file: name, packages }) === owner)) {
      sources.push(await readSource({ file, scope }));
    }

    found.push({ package: owner, sources });
  }

  return found;
}
