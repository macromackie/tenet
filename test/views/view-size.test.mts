/** A run on an overlay writes only the case's own files, whatever the size of the project. */
import { strict as assert } from 'node:assert';
import { platform } from 'node:process';
import { describe, it, type TestContext } from 'node:test';
import type { Edit } from 'tenet/protocol';
import { createRunIsolated, type ViewKind } from 'tenet/sandbox';
import { hasStarted } from './has-started.mts';
import { BIG_BYTES, makeBigProject } from './make-big-project.mts';
import { makeTempFolder } from './make-temp-folder.mts';
import { measureBytes } from './measure-bytes.mts';
import { waitUntil } from './wait-until.mts';

/** What a run on an overlay may write to the temporary folder: far less than the project. */
const BOUND_BYTES = 512 * 1_024;
const EDIT = [{ find: 'a', path: 'src/a.txt', replace: 'b' }];

/** Input of `measureRun`: the test's context, shared large project root, the kind of view, and the case's edits. */
type MeasureRunInput = Readonly<{ context: TestContext; edits: readonly Edit[]; kind: ViewKind; root: string }>;

/** What a run on a large project wrote to the temporary folder while its command ran. */
async function measureRun({ context, edits, kind, root }: MeasureRunInput): Promise<number> {
  const temp = await makeTempFolder({ context });
  const controller = new AbortController();
  const runIsolated = createRunIsolated({ signal: controller.signal, stateDirectory: '.tenet', view: kind });
  const running = runIsolated({ argv: ['sleep', '10'], cwd: '', edits, root });

  await waitUntil(async () => await hasStarted(temp));

  const bytes = await measureBytes(temp);

  controller.abort();
  await running;

  return bytes;
}

async function checkPlainRunAndCaseRun(context: TestContext): Promise<void> {
  const root = await makeBigProject({ context });
  const plain = await measureRun({ context, edits: [], kind: 'overlay', root });
  const withCase = await measureRun({ context, edits: EDIT, kind: 'overlay', root });
  const copied = await measureRun({ context, edits: [], kind: 'copy', root });

  assert.ok(plain < BOUND_BYTES, 'a plain run wrote more than its bound');
  assert.ok(withCase < BOUND_BYTES, 'a case run wrote more than its bound');
  assert.ok(copied > BIG_BYTES, 'a copy wrote less than the project, so the measure misses what a view writes');
}

void describe('view size', { skip: platform !== 'linux' }, () => {
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('a plain run and a case run on an overlay write less than 512 KiB for a project of 4 MiB', async (context) => await checkPlainRunAndCaseRun(context));
});
