/** The session document that maps each job key to its conversation and the entry it started after. */
import { defineDoc, type ConversationId, type EntryId } from '@earendil-works/pi-durable';

/** What the store remembers of each job. */
export type JobsState = {
  readonly forks: Readonly<Record<string, ConversationId>>;
  readonly starts: Readonly<Record<string, EntryId>>;
};

/** No job yet. */
function createNoJobs(): JobsState {
  return { forks: {}, starts: {} };
}

/** One document per storage. A restarted job finds its fork here. */
export const JobsDoc = defineDoc<JobsState>({
  initial: createNoJobs,
  kind: 'agent.jobs',
  scope: 'session',
  version: 1,
});
