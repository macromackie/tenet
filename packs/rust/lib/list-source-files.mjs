import { listFiles } from './list-files.mjs';

/** @typedef {{ readonly scope: string, readonly skip?: (file: string) => boolean }} ListSourceFilesInput */

/**
 * Every Rust source file a check judges: each `.rs` file from `listFiles` that `skip` does not
 * leave out. With `TENET_FILES` set they are the listed files; otherwise the walk of the scope.
 * @param {ListSourceFilesInput} input The scope folder and the files a check leaves out.
 * @returns {Promise<readonly string[]>} The relative paths.
 */
export async function listSourceFiles({ scope, skip }) {
  return listFiles({ match: (file) => file.endsWith('.rs') && !(skip?.(file) ?? false), scope });
}
