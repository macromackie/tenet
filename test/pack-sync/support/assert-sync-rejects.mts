/** Asserting that syncing a catalog against a test project fails with a matching `PackSyncError`. */
import { strict as assert } from 'node:assert';
import { type Catalog, PackSyncError } from 'tenet/pack-sync';
import type { TestProject } from './run-in-project.mts';
import { syncProject } from './sync-project.mts';

/** Input of `assertSyncRejects`. */
type AssertSyncRejectsInput = { readonly catalog: Catalog; readonly match: string; readonly project: TestProject };

/** Assert that `syncProject` rejects with a `PackSyncError` whose message includes `match`. */
export async function assertSyncRejects({ catalog, match, project }: AssertSyncRejectsInput): Promise<void> {
  await assert.rejects(
    async () => {
      await syncProject({ catalog, project });
    },
    (error: unknown) => error instanceof PackSyncError && error.message.includes(match),
  );
}
