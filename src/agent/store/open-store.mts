/** Opens one conversation folder as a pi-durable harness. */
import { join } from 'node:path';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { Models } from '@earendil-works/pi-ai';
import { createRegistry, Harness, type HarnessSettings } from '@earendil-works/pi-durable';
import { openNodeJsonlStorage } from '@earendil-works/pi-durable/storage/jsonl/node';
import { pruneConversation } from './prune-conversation.mts';
import type { Store } from './types.mts';

/** Compaction off, four retries after 1 s (15 s total backoff), and one stream attempt of at most 60 seconds. */
const SETTINGS = {
  compaction: { enabled: false },
  retry: { baseDelayMs: 1_000, enabled: true, maxRetries: 4 },
  stream: { maxRetries: 0, timeoutMs: 60_000 },
} as const satisfies HarnessSettings;

/** Input of `openStore`. */
type OpenStoreInput = {
  readonly conversation: string;
  readonly models: Models;
  readonly run: string;
  readonly stateDirectory: string;
};

type SettleLeftoversInput = { readonly harness: Harness };

/**
 * Stops the work a killed process left running, before any job of this process starts. Its finished turns stay saved,
 * and the job continues from them when it is asked for again.
 */
async function settleLeftovers({ harness }: SettleLeftoversInput): Promise<void> {
  const inspection = await harness.inspect(BACKGROUND_CONTEXT);

  for (const task of inspection.tasks) {
    // oxlint-disable-next-line no-await-in-loop -- Each abort is committed before the next, so the leftover tasks settle in a known order.
    await harness.abortTask(task.record.id, BACKGROUND_CONTEXT);
  }

  harness.resume();
  await harness.waitForIdle(BACKGROUND_CONTEXT);
}

/** Opens the folder of `conversation`, pruned by the run rule, with a base conversation that has one entry to fork at. */
export async function openStore({ conversation, models, run, stateDirectory }: OpenStoreInput): Promise<Store> {
  const directory = join(stateDirectory, conversation);

  await pruneConversation({ directory, run });

  const storage = await openNodeJsonlStorage(directory, BACKGROUND_CONTEXT);
  const registry = createRegistry();
  const harness = await Harness.open(storage, { models, registry, settings: SETTINGS }, BACKGROUND_CONTEXT);

  await settleLeftovers({ harness });

  const root = await harness.root(BACKGROUND_CONTEXT);

  await root.commit(async (tx) => {
    const page = await tx.scanEntries({ conversationId: root.id }, 1);

    if (page.items.length === 0) {
      await tx.appendEntry(root.id, { data: { base: true }, kind: 'agent.base' });
    }
  }, BACKGROUND_CONTEXT);

  async function close(): Promise<void> {
    await harness.close(BACKGROUND_CONTEXT);
  }

  return { close, harness, registry, root, storage };
}
