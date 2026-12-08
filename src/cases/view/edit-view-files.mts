import { join, relative, sep } from 'node:path';
import type { Edit } from '../../protocol/index.mts';
import { applyEdits, type EditedFile } from '../apply-edits.mts';
import { isShown } from './is-shown.mts';
import type { IsSkipped } from './view-types.mts';

/** Input of `editViewFiles`: the edits, the view's skip rule, the real project root and the scope relative to it. */
type EditViewFilesInput = Readonly<{ edits: readonly Edit[]; isSkipped: IsSkipped; root: string; scope: string }>;

/** Input of `isFileShown`: a project file's absolute path. */
type IsFileShownInput = Readonly<{ file: string }>;

/**
 * Apply a case's edits to the project files a view shows, and return each edited file's text. Nothing is written, and
 * an edit of a file the view leaves out fails as an edit of a missing file.
 */
export async function editViewFiles({ edits, isSkipped, root, scope }: EditViewFilesInput): Promise<readonly EditedFile[]> {
  function isFileShown({ file }: IsFileShownInput): boolean {
    const rel = relative(root, file).split(sep).join('/');

    return !rel.startsWith('..') && isShown({ isSkipped, path: rel });
  }

  const directory = join(root, scope);

  return await applyEdits({ directory, edits, isShown: isFileShown });
}
