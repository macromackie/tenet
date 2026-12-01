/**
 * The files a check judges. When the runner sets `TENET_FILES`, they come from the list of
 * governed files it names; otherwise the check walks its scope.
 */
import { readdir, readFile } from 'node:fs/promises';
import path from 'node:path';
import process from 'node:process';

/** @typedef {{ readonly match: (file: string) => boolean, readonly scope: string }} ListFilesInput */

const SKIPPED_FOLDERS = new Set(['.contracts', '.git', '.tenet', '.venv', '__pycache__', 'node_modules', 'site-packages', 'venv']);

/** @type {Promise<readonly string[] | undefined> | undefined} */
let listed;

/**
 * The governed files that `TENET_FILES` lists, relative to the scope, or undefined when the
 * variable is absent. The list is read once per process. A list that cannot be read fails, so
 * the check ends with exit code 2; the error names the variable, never its value.
 * @returns {Promise<readonly string[] | undefined>}
 */
export async function readFileList() {
  listed ??= readList({ file: process.env.TENET_FILES });

  return listed;
}

/**
 * Read the list file, one path per line.
 * @param {{ file: string | undefined }} input
 * @returns {Promise<readonly string[] | undefined>}
 */
async function readList({ file }) {
  if (file === undefined) {
    return;
  }

  const text = await readFile(file, 'utf-8').catch((/** @type {NodeJS.ErrnoException} */ error) => {
    throw new Error(`cannot read the file list that TENET_FILES names (${error.code ?? 'unknown error'})`);
  });

  return text.split('\n').filter((line) => line !== '');
}

/**
 * Every file a check judges that `match` accepts, relative to the scope with `/` separators and
 * sorted: the listed files when `TENET_FILES` is set, and the files of the walk otherwise.
 * @param {ListFilesInput} input The scope folder and the test each relative path must pass.
 * @returns {Promise<readonly string[]>} The relative paths.
 */
export async function listFiles({ match, scope }) {
  const list = await readFileList();

  return list === undefined ? walkFiles({ match, scope }) : list.filter((file) => match(file)).toSorted();
}

/**
 * Every file under the scope that `match` accepts, whatever `TENET_FILES` says, without the
 * folders `.contracts`, `.git`, `.tenet`, `.venv`, `venv`, `__pycache__`, `site-packages` and
 * `node_modules`. Use it only for files a check reads for context, such as a lockfile beside a
 * manifest; a check judges only files from `listFiles`.
 * @param {ListFilesInput} input The scope folder and the test each relative path must pass.
 * @returns {Promise<readonly string[]>} The relative paths, sorted.
 */
export async function walkFiles({ match, scope }) {
  const entries = await readdir(scope, { recursive: true, withFileTypes: true });
  const files = [];

  for (const entry of entries) {
    const relative = path.relative(scope, path.join(entry.parentPath, entry.name)).split(path.sep).join('/');
    const hidden = relative.split('/').some((part) => SKIPPED_FOLDERS.has(part));

    if (entry.isFile() && !hidden && match(relative)) {
      files.push(relative);
    }
  }

  return files.toSorted();
}
