/** Finds or makes the conversation a job runs in. */
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { ConversationId, EntryId, Tx } from '@earendil-works/pi-durable';
import { Option } from 'effect';
import { JobsDoc, type JobsState } from './job-docs.mts';
import { StoreError } from './store-error.mts';
import type { JobPlace, Store } from './types.mts';

/** Input of `claimJob`. */
type ClaimJobInput = { readonly isFork: boolean; readonly key: string; readonly store: Store };

type ReadNewestEntryInput = ClaimJobInput & { readonly tx: Tx };

type CreatePlaceInput = ReadNewestEntryInput & { readonly start: EntryId };

async function createPlace({ isFork, start, store, tx }: CreatePlaceInput): Promise<ConversationId> {
  if (!isFork) {
    return store.root.id;
  }

  const created = await tx.forkConversation(store.root.id, start, { ownership: { kind: 'ownerless' } });

  return created.id;
}

async function readNewestEntry({ store, tx }: ReadNewestEntryInput): Promise<EntryId> {
  const page = await tx.scanEntries({ conversationId: store.root.id }, 1);
  const [newest] = page.items;

  if (newest === undefined) {
    throw new StoreError({ message: 'the base conversation has no entry to start a job at' });
  }

  return newest.id;
}

type ReadKnownPlaceInput = { readonly jobs: JobsState; readonly key: string };

function readKnownPlace({ jobs, key }: ReadKnownPlaceInput): Option.Option<JobPlace> {
  const conversationId = jobs.forks[key];
  const start = jobs.starts[key];

  if (conversationId === undefined || start === undefined) {
    return Option.none();
  }

  return Option.some({ conversationId, start });
}

async function placeJob(input: ReadNewestEntryInput): Promise<JobPlace> {
  const { key } = input;
  const jobs = await input.tx.doc(JobsDoc);
  const known = readKnownPlace({ jobs, key });

  if (Option.isSome(known)) {
    return known.value;
  }

  const start = await readNewestEntry(input);
  const conversationId = await createPlace({ ...input, start });

  const place = { conversationId, start };

  Object.assign(jobs, { forks: { ...jobs.forks, [key]: conversationId }, starts: { ...jobs.starts, [key]: start } });

  return place;
}

/**
 * Returns the place of job `key`. The same key always maps to the same place, so a restarted job finds its saved
 * turns. A forked job gets a fork of the base at its newest entry, which leaves the base unchanged.
 */
export async function claimJob(input: ClaimJobInput): Promise<JobPlace> {
  return await input.store.root.commit(async (tx) => await placeJob({ ...input, tx }), BACKGROUND_CONTEXT);
}
