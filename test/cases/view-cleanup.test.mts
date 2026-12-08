import { strict as assert } from 'node:assert';
import { access, chmod, mkdir } from 'node:fs/promises';
import { join } from 'node:path';
import { describe, it } from 'node:test';
import { createViewTracker } from 'tenet/cases';

const LOCKED_MODE = 0o000;

/** Clause (sandbox): A sandboxed command sees a view of the project whose writes are discarded when it ends. */
async function checkDisposesUnreadableWorkdir(): Promise<void> {
  const tracker = createViewTracker();
  const view = await tracker.makeDirectory();
  const innerWork = join(view.directory, 'work', 'work');

  await mkdir(innerWork, { recursive: true });
  await chmod(innerWork, LOCKED_MODE);

  await view.dispose();
  await assert.rejects(async () => await access(view.directory));
}

void describe('view cleanup', () => {
  void it('removes a view containing a 0o000 overlayfs work directory without EACCES', async () => {
    await checkDisposesUnreadableWorkdir();
  });
});
