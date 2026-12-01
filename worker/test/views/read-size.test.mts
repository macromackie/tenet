/** A keeper's reading of a case writes only the case's own files, whatever the size of the project. */
import { strict as assert } from 'node:assert';
import { describe, it, type TestContext } from 'node:test';
import { Option } from 'effect';
import { buildLayers, createViewTracker } from '../../cases/index.mts';
import { makeBigProject } from './make-big-project.mts';
import { makeTempFolder } from './make-temp-folder.mts';
import { measureBytes } from './measure-bytes.mts';

/** What a reading may write to the temporary folder: far less than the project. */
const BOUND_BYTES = 1_024 * 1_024;
const EDIT = [{ find: 'a', path: 'src/a.txt', replace: 'b' }];
const NO_TREE = Option.none<string>();

async function checkReadingOfCaseOnProject(context: TestContext): Promise<void> {
  const root = await makeBigProject({ context });
  const temp = await makeTempFolder({ context });
  const tracker = createViewTracker();
  const layers = await buildLayers({ edits: EDIT, root, scope: '', stateDirectory: '.tenet', tracker, tree: NO_TREE });
  const bytes = await measureBytes(temp);

  await layers.dispose();

  assert.ok(bytes < BOUND_BYTES, 'a reading wrote more than its bound');
}

void describe('read size', () => {
  // Clause: Edits and trees are applied to the view and never to the project.
  void it('a reading of a case on a project of 32 MiB writes less than 1 MiB', async (context) => await checkReadingOfCaseOnProject(context));
});
