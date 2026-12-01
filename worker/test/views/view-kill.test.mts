/** A container that a killed worker left running is stopped, and its view removed, by the next run's first view. */
import { strict as assert } from 'node:assert';
import { once } from 'node:events';
import { describe, it, type TestContext } from 'node:test';
import { createViewTracker } from '../../cases/index.mts';
import { hasImage, makeProject, runTool } from '../sandbox/index.mts';
import { countViewsOf } from './count-views-of.mts';
import { startViewWorker } from './start-view-worker.mts';
import { waitUntil } from './wait-until.mts';

const IMAGE = 'alpine:3.20';

/** Input of `killWorker`: the test's context. */
type KillWorkerInput = Readonly<{ context: TestContext }>;

/** The containers of views that one worker made, still on the Docker host. */
async function countContainersOf(owner: number): Promise<number> {
  const listed = await runTool({ commandArguments: ['ps', '--all', '--filter', 'label=tenet.view', '--format', '{{.Label "tenet.view"}}'], file: 'docker' });
  const marker = `-${String(owner)}-`;

  return listed.stdout.split('\n').filter((view) => view.includes(marker)).length;
}

/** Start a worker whose command runs in a container, kill it once the container runs, and say what it left. */
async function killWorker({ context }: KillWorkerInput): Promise<Readonly<{ containers: number; owner: number }>> {
  const root = await makeProject({ context, files: { 'a.txt': 'a\n' } });
  const worker = startViewWorker({ image: IMAGE, kind: 'copy', root, seconds: '613' });
  const owner = worker.pid ?? 0;

  await waitUntil(async () => (await countContainersOf(owner)) > 0);
  worker.kill('SIGKILL');
  await once(worker, 'exit');

  const containers = await countContainersOf(owner);

  return { containers, owner };
}

async function checkNextViewStopsContainerOf(context: TestContext): Promise<void> {
  const isReady = await hasImage({ image: IMAGE });

  if (!isReady) {
    context.skip(`docker or the ${IMAGE} image is not available`);

    return;
  }

  const { containers, owner } = await killWorker({ context });
  const view = await createViewTracker().makeDirectory();

  await view.dispose();

  const left = [await countContainersOf(owner), await countViewsOf(owner)];

  assert.equal(containers, 1);
  assert.deepEqual(left, [0, 0]);
}

void describe('view kill', () => {
  // Clause: A sandboxed command sees a view of the project whose writes are discarded when it ends.
  void it('the next view stops the container of a killed worker and removes its view', async (context) => await checkNextViewStopsContainerOf(context));
});
