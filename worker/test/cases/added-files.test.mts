/** Tests of an edit with an empty find, which adds a file to the case. */

import { strict as assert } from 'node:assert';
import { describe, it } from 'node:test';
import { applyEdits } from '../../cases/index.mts';
import { makeProject, readText } from '../sandbox/index.mts';

const SOURCE = 'const a = 1;\nconst b = 1;\nconst c = 2;\n';

/** The view shows every file. */
function isEveryFileShown(): boolean {
  return true;
}

/** The view shows no file. */
function isNoFileShown(): boolean {
  return false;
}

/** Input of `addFile`: the scope folder, the new file's path, and whether the view shows it. */
type AddFileInput = Readonly<{ directory: string; isShown?: () => boolean; path: string }>;

/** Adds one file with an empty find. */
async function addFile({ directory, isShown = isEveryFileShown, path }: AddFileInput): Promise<void> {
  await applyEdits({ directory, edits: [{ find: '', path, replace: 'new\n' }], isShown });
}

void describe('an edit with an empty find', () => {
  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('adds a missing file, and later edits of the case see it', async (context) => {
    const directory = await makeProject({ context, files: { 'src/a.ts': SOURCE } });

    const edits = [
      { find: '', path: 'src/lib/helper.ts', replace: 'export const one = 1;\n' },
      { find: 'const c = 2;', path: 'src/a.ts', replace: 'const c = one + 1;' },
      { find: 'one = 1', path: 'src/lib/helper.ts', replace: 'one = 2 - 1' },
    ];

    const edited = await applyEdits({ directory, edits, isShown: isEveryFileShown });

    const shapes = edited.map(({ file, isAdded, text }) => {
      const start = file.lastIndexOf('/src/');

      return [file.slice(start), isAdded, text];
    });

    assert.deepEqual(shapes, [
      ['/src/lib/helper.ts', true, 'export const one = 2 - 1;\n'],
      ['/src/a.ts', false, 'const a = 1;\nconst b = 1;\nconst c = one + 1;\n'],
    ]);
    await assert.rejects(async () => await readText({ path: 'src/lib/helper.ts', root: directory }));
  });

  // Clause (contract-format): A cases file lists exam cases as edits to the governed code or as small file trees.
  void it('is refused on a file that exists, a path outside the scope, a hidden path and a contract folder', async (context) => {
    const directory = await makeProject({ context, files: { 'a.txt': 'x\n', 'src/file.txt': 'f\n' } });
    const twice = [{ find: '', path: 'b.txt', replace: 'one\n' }, { find: '', path: 'b.txt', replace: 'two\n' }];

    await assert.rejects(async () => await addFile({ directory, path: 'a.txt' }), /edit 1 in "a.txt": the file already exists; an empty find adds a new file/v);
    await assert.rejects(async () => await addFile({ directory, path: '../b.txt' }), /leaves the scope/v);
    await assert.rejects(async () => await addFile({ directory, path: 'src/file.txt/b.txt' }), /a folder on the way is a file/v);
    await assert.rejects(async () => await addFile({ directory, isShown: isNoFileShown, path: 'b.txt' }), /the view hides this path/v);
    await assert.rejects(async () => await addFile({ directory, path: 'pkg/.contracts/rule/new.md' }), /Tenet owns every \.contracts folder/v);
    await assert.rejects(async () => await applyEdits({ directory, edits: twice, isShown: isEveryFileShown }), /edit 2 in "b.txt": the file already exists/v);
  });
});
