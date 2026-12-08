/** Puts one job in its conversation: its place, its tools, its model and its session. */
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import { type Conversation, ProviderDoc } from '@earendil-works/pi-durable';
import { Effect } from 'effect';
import type { AgentInput } from '../../protocol/index.mts';
import type { ModelRef } from '../models/index.mts';
import type { AbortExit, ActiveJob, JobSessions } from '../session/index.mts';
import { buildExtension, type JobExtension } from './build-extension.mts';
import { claimJob } from './claim-job.mts';
import { StoreError } from './store-error.mts';
import type { JobPlace, Store } from './types.mts';

/** Input of `prepareJob`. */
export type PrepareJobInput = {
  readonly input: AgentInput;
  readonly job: ActiveJob;
  readonly key: string;
  readonly ref: ModelRef;
  readonly sessions: JobSessions;
  readonly store: Store;
};

/** A job ready to submit to. */
export type PreparedJob = {
  readonly built: JobExtension;
  readonly conversation: Conversation;
  readonly place: JobPlace;
  readonly sessionId: string;
};

type BindAbortInput = { readonly conversation: Conversation; readonly job: ActiveJob };

/**
 * A failed job stops at once, instead of waiting out the harness's retries: a refused request, a cancel or the
 * runtime's close aborts its conversation. The abort's failure is kept as its exit, which the job's run and the
 * runtime's close wait for and raise.
 */
function bindAbort({ conversation, job }: BindAbortInput): void {
  async function abortJob(): Promise<AbortExit> {
    const aborting = Effect.tryPromise(async () => await conversation.abort(BACKGROUND_CONTEXT));

    return await Effect.runPromiseExit(aborting);
  }

  job.bindAbort({ abortJob });
}

type OpenConversationInput = PrepareJobInput & { readonly place: JobPlace };

async function openConversation({ place, store }: OpenConversationInput): Promise<Conversation> {
  const conversation = await store.harness.conversation(place.conversationId, BACKGROUND_CONTEXT);

  if (conversation === undefined) {
    throw new StoreError({ message: 'the conversation of a saved job is missing' });
  }

  return conversation;
}

type ReadSessionIdInput = { readonly conversation: Conversation; readonly key: string; readonly store: Store };

/** The provider session id pi-durable sends with each request of the conversation, which names the job. */
async function readSessionId({ conversation, key, store }: ReadSessionIdInput): Promise<string> {
  const provider = await store.harness.snapshot(ProviderDoc, conversation.id, BACKGROUND_CONTEXT);

  return provider?.sessionId ?? key;
}

/** Claims the job's place, installs its tools and configures its conversation with this process's agent. */
export async function prepareJob(prepare: PrepareJobInput): Promise<PreparedJob> {
  const { input, job, key, ref, store } = prepare;
  const place = await claimJob({ isFork: input.fork, key, store });
  const conversation = await openConversation({ ...prepare, place });
  const built = buildExtension({ job, key, submit: input.submit, tools: input.tools });

  store.registry.install(built.extension);
  await conversation.configure(
    { extensions: [built.extension], instructions: input.instructions, model: ref, tools: built.tools },
    BACKGROUND_CONTEXT,
  );

  const sessionId = await readSessionId({ conversation, key, store });

  prepare.sessions.register({ job, sessionId });
  bindAbort({ conversation, job });

  return { built, conversation, place, sessionId };
}
