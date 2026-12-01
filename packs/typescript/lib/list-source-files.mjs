import { readFile, readdir, stat } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

/** @typedef {{ readonly scope: string, readonly skip?: (file: string) => boolean }} ListSourceFilesInput */

/** @typedef {{ readonly match: RegExp, readonly scope: string, readonly skip?: (file: string) => boolean }} ListFilesInput */

const SOURCE = /\.(?:ts|tsx|mts|cts)$/u;
const DECLARATION = /\.d\.(?:ts|mts|cts)$/u;
const SKIPPED_FOLDERS = new Set(['.contracts', '.git', '.tenet', 'node_modules']);

/**
 * Every TypeScript source file a check judges, relative to the scope with `/` separators and
 * sorted: the `.ts`, `.tsx`, `.mts` and `.cts` files of `listGovernedFiles`, without declaration
 * files.
 * @param {ListSourceFilesInput} input The scope folder and the files a check leaves out.
 * @returns {Promise<readonly string[]>} The relative paths.
 */
export async function listSourceFiles({ scope, skip }) {
  return listFiles({ match: SOURCE, scope, skip: (file) => DECLARATION.test(file) || (skip?.(file) ?? false) });
}

/**
 * Every file of `listGovernedFiles` whose name matches `match`, minus the files `skip` leaves
 * out. Use it for files that are not TypeScript source, such as `package.json`.
 * @param {ListFilesInput} input The scope folder, the file name pattern and the files a check leaves out.
 * @returns {Promise<readonly string[]>} The relative paths.
 */
export async function listFiles({ match, scope, skip }) {
  const files = await listGovernedFiles({ scope });

  return files.filter((file) => match.test(file.split('/').at(-1) ?? file) && !(skip?.(file) ?? false));
}

/**
 * The files a check may judge, relative to the scope with `/` separators and sorted. When the
 * runner sets `TENET_FILES`, they are the lines of the file it names: the files the contract
 * governs, already chosen by the engine. Otherwise they are every file under the scope, without
 * the folders `node_modules`, `.git`, `.tenet` and `.contracts`. It throws when the scope is not
 * a folder or the list cannot be read, because then the check cannot read its scope at all.
 * @param {{ scope: string }} input The scope folder.
 * @returns {Promise<readonly string[]>} The relative paths.
 */
export async function listGovernedFiles({ scope }) {
  const list = process.env.TENET_FILES;

  if (!(await stat(scope)).isDirectory()) {
    throw new Error(`the scope ${scope} is not a folder`);
  }

  if (list !== undefined) {
    const text = await readFile(list, 'utf-8').catch((error) => {
      throw new Error(`cannot read the file list that TENET_FILES names (${error.code ?? 'unknown error'})`);
    });

    return text.split('\n').filter((line) => line !== '').toSorted();
  }

  const files = [];
  const folders = [''];

  for (const folder of folders) {
    for (const entry of await readdir(path.join(scope, folder), { withFileTypes: true })) {
      const relative = folder === '' ? entry.name : `${folder}/${entry.name}`;

      if (entry.isDirectory() && !SKIPPED_FOLDERS.has(entry.name)) {
        folders.push(relative);
      } else if (entry.isFile()) {
        files.push(relative);
      }
    }
  }

  return files.toSorted();
}
