/** Resolve the file of a `mod name;` declaration the way rustc does, without `#[path]`. */
import path from 'node:path';
import { existsInScope, folderOf, joinPath } from './read-cargo.mjs';

/** @typedef {{ readonly ancestors: readonly string[], readonly file: string, readonly name: string, readonly scope: string }} FindModuleFileInput */

const OWN_FOLDER_FILES = new Set(['lib.rs', 'main.rs', 'mod.rs']);

/**
 * The folder that holds the child modules of a source file: its own folder for `lib.rs`,
 * `main.rs` and `mod.rs`, and a folder named after the file for every other one.
 * @param {{ file: string }} input The source path relative to the scope.
 * @returns {string}
 */
export function readModuleFolder({ file }) {
  return OWN_FOLDER_FILES.has(path.posix.basename(file)) || file.split('/').length === 1 ? folderOf({ file }) : file.replace(/\.rs$/u, '');
}

/**
 * The file of module `name` declared in `file`, inside inline modules named by `ancestors` from
 * the outside in: `name.rs` or `name/mod.rs`. Undefined when neither exists.
 * @param {FindModuleFileInput} input
 * @returns {string | undefined}
 */
export function findModuleFile({ ancestors, file, name, scope }) {
  const base = [readModuleFolder({ file }), ...ancestors].filter((part) => part !== '').join('/');

  return [`${name}.rs`, `${name}/mod.rs`].map((relative) => joinPath({ folder: base, relative })).find((candidate) => existsInScope({ file: candidate, scope }));
}
