/** Every project file, for a job whose payload carries no file list. */
import { glob, stat } from 'node:fs/promises';
import { join, relative } from 'node:path';

/** Folders whose files are never project source. Dot folders, such as `.git`, are skipped by the glob itself. */
const SKIPPED_FOLDERS: ReadonlySet<string> = new Set(['node_modules']);

/** Tells whether the glob skips a folder by its name. */
function isSkipped(name: string): boolean {
  return SKIPPED_FOLDERS.has(name);
}

/** Input of `listProjectFiles`. `stateDirectory` is left out. */
type ListProjectFilesInput = { readonly root: string; readonly stateDirectory: string };

/**
 * The regular files under the root, relative to it and sorted, without dot files, dot folders, `node_modules` and the
 * state directory.
 */
export async function listProjectFiles({ root, stateDirectory }: ListProjectFilesInput): Promise<readonly string[]> {
  const state = relative(root, stateDirectory);
  const files: string[] = [];

  for await (const path of glob('**/*', { cwd: root, exclude: isSkipped })) {
    const full = join(root, path);
    // Each path is tested as the glob yields it.
    const found = await stat(full);
    const isState = state !== '' && (path === state || path.startsWith(`${state}/`));

    if (found.isFile() && !isState) {
      files.push(path);
    }
  }

  return files.toSorted();
}
