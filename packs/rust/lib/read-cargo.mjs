/**
 * Read the Cargo layout of a scope: every `Cargo.toml`, the packages they declare, the crate root
 * files of each package, and which packages each workspace holds.
 */
import { existsSync } from 'node:fs';
import path from 'node:path';
import { walkFiles } from './list-files.mjs';
import { lookup, readManifest } from './read-manifest.mjs';
import { skipUnreadable } from './skip-unreadable.mjs';

/**
 * One package: a `Cargo.toml` with a `[package]` table. `folder` is its folder relative to the
 * scope, empty for the scope itself. `library` is the library root, such as `src/lib.rs`, or
 * empty; `roots` lists every crate root: the library, binaries, tests, benches, examples and
 * `build.rs`. All paths are relative to the scope.
 * @typedef {{ readonly folder: string, readonly library: string, readonly manifest: import('./read-manifest.mjs').Manifest, readonly roots: readonly string[] }} Package
 */

/**
 * One workspace: a `Cargo.toml` with a `[workspace]` table, and the packages it holds.
 * @typedef {{ readonly folder: string, readonly manifest: import('./read-manifest.mjs').Manifest, readonly members: readonly Package[] }} Workspace
 */

/**
 * The Cargo layout of a scope. `standalone` lists the packages that no workspace holds.
 * @typedef {{ readonly manifests: readonly import('./read-manifest.mjs').Manifest[], readonly packages: readonly Package[], readonly standalone: readonly Package[], readonly workspaces: readonly Workspace[] }} Cargo
 */

/** @typedef {{ readonly scope: string }} ReadCargoInput */

const ROOT_FOLDERS = ['tests', 'benches', 'examples'];

/** @type {Map<string, Promise<Cargo>>} */
const READ = new Map();

/**
 * Read every `Cargo.toml` under the scope. The layout is read once per scope and process, so a
 * check may call this for every source it inspects. It is context: every manifest is read,
 * whatever `TENET_FILES` lists, and a manifest that cannot be parsed is skipped with a note.
 * @param {ReadCargoInput} input The scope folder.
 * @returns {Promise<Cargo>} The layout.
 */
export async function readCargo({ scope }) {
  const known = READ.get(scope) ?? readLayout({ scope });

  READ.set(scope, known);

  return known;
}

/**
 * Read the layout of the scope from disk.
 * @param {ReadCargoInput} input The scope folder.
 * @returns {Promise<Cargo>} The layout.
 */
async function readLayout({ scope }) {
  const files = await walkFiles({ match: (file) => file.endsWith('.rs') || path.posix.basename(file) === 'Cargo.toml', scope });
  const manifests = [];

  for (const file of files.filter((name) => name.endsWith('Cargo.toml'))) {
    const manifest = await skipUnreadable({ file, read: () => readManifest({ file, scope }) });

    if (manifest !== undefined) {
      manifests.push(manifest);
    }
  }

  const packages = manifests.filter(({ value }) => lookup({ key: ['package'], value }) !== undefined).map((manifest) => readPackage({ files, manifest }));
  const workspaces = manifests.filter(({ value }) => lookup({ key: ['workspace'], value }) !== undefined).map((manifest) => ({ folder: folderOf({ file: manifest.path }), manifest, members: listMembers({ manifest, packages }) }));
  const held = new Set(workspaces.flatMap(({ members }) => members));

  return { manifests, packages, standalone: packages.filter((found) => !held.has(found)), workspaces };
}

/**
 * The package that holds a file: the one with the deepest folder above it.
 * @param {{ file: string, packages: readonly Package[] }} input
 * @returns {Package | undefined}
 */
export function findPackage({ file, packages }) {
  const holders = packages.filter(({ folder }) => folder === '' || file.startsWith(`${folder}/`));

  return holders.toSorted((left, right) => right.folder.length - left.folder.length)[0];
}

/**
 * Tell whether a file is a crate root: one of its package's roots, or, for a file that no
 * package holds, a `src/lib.rs`, `src/main.rs` or `build.rs` by Cargo's conventions.
 * @param {{ cargo: Cargo, file: string }} input
 * @returns {boolean}
 */
export function isCrateRoot({ cargo, file }) {
  const found = findPackage({ file, packages: cargo.packages });

  if (found !== undefined) {
    return found.roots.includes(file);
  }

  return /(?:^|\/)(?:src\/lib|src\/main|build)\.rs$/u.test(file);
}

/**
 * Tell whether a file is the root of a library crate: its package's library, or, for a file that
 * no package holds, a `src/lib.rs`.
 * @param {{ cargo: Cargo, file: string }} input
 * @returns {boolean}
 */
export function isLibraryRoot({ cargo, file }) {
  const found = findPackage({ file, packages: cargo.packages });

  return found === undefined ? /(?:^|\/)src\/lib\.rs$/u.test(file) : found.library === file;
}

/**
 * The folder of a relative path, empty for a file at the scope root.
 * @param {{ file: string }} input
 * @returns {string}
 */
export function folderOf({ file }) {
  const folder = path.posix.dirname(file);

  return folder === '.' ? '' : folder;
}

/**
 * Join a folder and a relative path, as paths relative to the scope.
 * @param {{ folder: string, relative: string }} input
 * @returns {string}
 */
export function joinPath({ folder, relative }) {
  return folder === '' ? relative : `${folder}/${relative}`;
}

/**
 * Tell whether a file exists under the scope.
 * @param {{ file: string, scope: string }} input
 * @returns {boolean}
 */
export function existsInScope({ file, scope }) {
  return existsSync(path.join(scope, file));
}

/**
 * Describe one package and find its crate roots among the files.
 * @param {{ files: readonly string[], manifest: import('./read-manifest.mjs').Manifest }} input
 * @returns {Package}
 */
function readPackage({ files, manifest }) {
  const folder = folderOf({ file: manifest.path });
  const inside = new Set(files.filter((file) => folder === '' || file.startsWith(`${folder}/`)).map((file) => (folder === '' ? file : file.slice(folder.length + 1))));
  const libraryPath = lookup({ key: ['lib', 'path'], value: manifest.value });
  const library = typeof libraryPath === 'string' ? libraryPath : 'src/lib.rs';
  const binaries = lookup({ key: ['bin'], value: manifest.value });
  const named = Array.isArray(binaries) ? binaries.map((entry) => lookup({ key: ['path'], value: entry })).filter((entry) => typeof entry === 'string') : [];
  const found = [...inside].filter((file) => isConventionalRoot({ file }));
  const roots = [...new Set([...named, ...found, ...(inside.has(library) ? [library] : [])])].toSorted();

  return { folder, library: inside.has(library) ? joinPath({ folder, relative: library }) : '', manifest, roots: roots.map((relative) => joinPath({ folder, relative })) };
}

/**
 * Tell whether a path inside a package is a crate root by Cargo's conventions.
 * @param {{ file: string }} input The path relative to the package folder.
 * @returns {boolean}
 */
function isConventionalRoot({ file }) {
  const parts = file.split('/');
  const [top = '', second = '', third = ''] = parts;

  if (file === 'build.rs' || file === 'src/main.rs') {
    return true;
  }

  if (top === 'src' && second === 'bin') {
    return parts.length === 3 || (parts.length === 4 && parts[3] === 'main.rs');
  }

  return ROOT_FOLDERS.includes(top) && (parts.length === 2 || (parts.length === 3 && third === 'main.rs')) && file.endsWith('.rs');
}

/**
 * The packages a workspace holds: itself when it has `[package]`, and each package whose folder
 * matches a `members` glob and no `exclude` glob.
 * @param {{ manifest: import('./read-manifest.mjs').Manifest, packages: readonly Package[] }} input
 * @returns {readonly Package[]}
 */
function listMembers({ manifest, packages }) {
  const root = folderOf({ file: manifest.path });
  const members = lookup({ key: ['workspace', 'members'], value: manifest.value });
  const exclude = lookup({ key: ['workspace', 'exclude'], value: manifest.value });
  const globs = (list) => (Array.isArray(list) ? list.filter((entry) => typeof entry === 'string').map((entry) => joinPath({ folder: root, relative: entry.replace(/\/$/u, '') })) : []);
  const included = globs(members);
  const excluded = globs(exclude);

  return packages.filter(({ folder }) => folder === root || (included.some((glob) => matchGlob({ glob, path: folder })) && !excluded.some((glob) => matchGlob({ glob, path: folder }))));
}

/**
 * Match a path against a Cargo member glob, where `*` and `?` stay inside one path segment.
 * @param {{ glob: string, path: string }} input
 * @returns {boolean}
 */
function matchGlob({ glob, path: target }) {
  const pattern = glob.split('/').map((part) => part.replaceAll(/[.+^${}()|[\]\\]/gu, '\\$&').replaceAll('*', '[^/]*').replaceAll('?', '[^/]')).join('/');

  return new RegExp(`^${pattern}$`, 'u').test(target);
}
