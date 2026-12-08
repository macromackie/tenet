/** Sequential background deleter for warm-slot trash batches, preventing APFS unlink contention. */
import { rm } from 'node:fs/promises';
import { settle } from '../../cases/index.mts';

/** Background trash deleter attached to one `WarmContainerPool`. */
type TrashReaper = Readonly<{
  drain: () => Promise<void>;
  enqueue: (batchDir: string) => void;
}>;

/** Removes one trash batch directory, swallowing errors so a failed unlink never stops later batches. */
async function removeBatch(batchDir: string): Promise<void> {
  async function removeDirectory(): Promise<void> {
    await rm(batchDir, { force: true, recursive: true });
  }

  await settle({ run: removeDirectory });
}

class SequentialTrashReaper {
  readonly #pendingBatches: string[] = [];
  readonly #runningWorkers = new Map<string, Promise<void>>();

  async #drainLoop(): Promise<void> {
    let nextBatch = this.#pendingBatches.shift();

    while (nextBatch !== undefined) {
      // oxlint-disable-next-line no-await-in-loop -- Deliberately serializes rm -rf across batches to eliminate APFS lock contention.
      await removeBatch(nextBatch);

      nextBatch = this.#pendingBatches.shift();
    }

    this.#runningWorkers.delete('worker');
  }

  enqueue(batchDir: string): void {
    this.#pendingBatches.push(batchDir);

    if (this.#runningWorkers.has('worker')) {
      return;
    }

    const worker = this.#drainLoop();

    this.#runningWorkers.set('worker', worker);
  }

  async drain(): Promise<void> {
    const active = this.#runningWorkers.get('worker');

    if (active !== undefined) {
      await active;
    }
  }
}

/** Creates a 1-at-a-time background trash deleter that drains completely when `drain()` is awaited. */
export function createTrashReaper(): TrashReaper {
  const reaper = new SequentialTrashReaper();

  async function drain(): Promise<void> {
    await reaper.drain();
  }

  function enqueue(batchDir: string): void {
    reaper.enqueue(batchDir);
  }

  return { drain, enqueue };
}
