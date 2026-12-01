import path from 'node:path';
import { listFiles } from './list-files.mjs';

/** @typedef {{ readonly pattern?: RegExp, readonly scope: string, readonly skip?: (file: string) => boolean }} ListSourceFilesInput */

const PYTHON = /\.py$/u;

/**
 * Every file a check judges whose name matches the pattern, `.py` files by default, relative to
 * the scope with `/` separators and sorted. The files come from `listFiles`: the governed files
 * when `TENET_FILES` is set, and otherwise the walk of the scope.
 * @param {ListSourceFilesInput} input The scope folder, the file name pattern and the files a check leaves out.
 * @returns {Promise<readonly string[]>} The relative paths.
 */
export async function listSourceFiles({ pattern = PYTHON, scope, skip }) {
  return listFiles({ match: (file) => pattern.test(path.posix.basename(file)) && !(skip?.(file) ?? false), scope });
}
