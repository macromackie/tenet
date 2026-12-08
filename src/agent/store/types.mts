/** Types of the conversation store. */
import type { Conversation, ConversationId, EntryId, Harness, Registry, Storage } from '@earendil-works/pi-durable';

/** One conversation folder: its storage, its harness and its base conversation. */
export type Store = {
  readonly close: () => Promise<void>;
  readonly harness: Harness;
  readonly registry: Registry;
  readonly root: Conversation;
  readonly storage: Storage;
};

/** Where a job runs: its conversation, and the entry its own entries come after. */
export type JobPlace = { readonly conversationId: ConversationId; readonly start: EntryId };
