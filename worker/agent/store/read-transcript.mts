/** Reads what one job left in its conversation: its finished turns and its submission. */
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { AssistantMessage, Message } from '@earendil-works/pi-ai';
import type { Conversation, EntryId, EntryRecord } from '@earendil-works/pi-durable';
import { Option, Schema } from 'effect';

/** More entries than a job can write within its request limit. */
const MAX_ENTRIES = 2_000;

const Submitted = Schema.Struct({ key: Schema.String, value: Schema.Unknown });
const decodeSubmitted = Schema.decodeUnknownOption(Submitted, { onExcessProperty: 'error' });

/** Input of `readTranscript`. */
type ReadTranscriptInput = {
  readonly conversation: Conversation;
  readonly key: string;
  readonly start: EntryId;
  readonly submitName: string;
};

/** A job's finished turns, oldest first, its last failed turn and its submission. */
export type Transcript = {
  readonly lastError: Option.Option<string>;
  readonly submitted: Option.Option<unknown>;
  readonly turns: readonly AssistantMessage[];
};

type ReadSubmissionInput = Pick<ReadTranscriptInput, 'key' | 'submitName'> & { readonly message: Message };

function readSubmission({ key, message, submitName }: ReadSubmissionInput): Option.Option<unknown> {
  if (message.role !== 'toolResult' || message.toolName !== submitName || message.isError) {
    return Option.none();
  }

  const details = decodeSubmitted(message.details);

  return Option.flatMap(details, (found) => Option.liftPredicate(found.value, () => found.key === key));
}

/** Stop reasons of a turn that failed and is not part of the job's transcript. */
const FAILED_STOPS: ReadonlySet<string> = new Set(['aborted', 'error']);

type ReadMessageInput = Pick<EntryRecord, 'model'>;

function readMessage({ model = [] }: ReadMessageInput): Option.Option<Message> {
  const [message] = model;

  return Option.fromNullishOr(message);
}

function isFinishedTurn(message: AssistantMessage): boolean {
  return !FAILED_STOPS.has(message.stopReason);
}

/** Reads the entries after `start`. A submission counts only when it carries this job's key. */
export async function readTranscript(input: ReadTranscriptInput): Promise<Transcript> {
  const { conversation, start } = input;
  const page = await conversation.entries({ minEntryId: start }, MAX_ENTRIES, undefined, BACKGROUND_CONTEXT);

  const newestFirst = page.items.flatMap((entry) => {
    const message = readMessage(entry);

    return Option.toArray(message);
  });

  const messages = newestFirst.toReversed();
  const assistants = messages.filter((message) => message.role === 'assistant');

  const submissions = messages.flatMap((message) => {
    const found = readSubmission({ ...input, message });

    return Option.toArray(found);
  });

  const failed = assistants.filter((message) => !isFinishedTurn(message));
  const lastFailed = failed.at(-1);
  const lastSubmission = submissions.at(-1);

  return {
    lastError: Option.fromNullishOr(lastFailed?.errorMessage),
    submitted: Option.fromNullishOr(lastSubmission),
    turns: assistants.filter((message) => isFinishedTurn(message)),
  };
}
