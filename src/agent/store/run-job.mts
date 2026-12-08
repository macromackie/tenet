/** Runs one job in its conversation until it settles. */
import { randomUUID } from 'node:crypto';
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context';
import type { InputSubmissionDraft } from '@earendil-works/pi-durable';
import { Option } from 'effect';
import { prepareJob, type PrepareJobInput, type PreparedJob } from './prepare-job.mts';
import { readTranscript, type Transcript } from './read-transcript.mts';

/** What a job that a killed process left unfinished is told when it is asked for again. */
const CONTINUE_MESSAGE = 'Continue the job where it stopped.';

/** Input of `runJob`. */
type RunJobInput = PrepareJobInput;

type ReadDraftInput = RunJobInput & { readonly prepared: PreparedJob };

/** The first submission of a job, or a request to continue when an earlier process already submitted it. */
async function readDraft({ input, key, prepared, store }: ReadDraftInput): Promise<InputSubmissionDraft> {
  const prior = await store.storage.submissionByRequest(prepared.conversation.id, key, BACKGROUND_CONTEXT);

  if (prior === undefined) {
    return { content: input.message, requestId: key, type: 'input' };
  }

  return { content: CONTINUE_MESSAGE, requestId: `${key}#${randomUUID()}`, type: 'input' };
}

async function settleJob(drive: ReadDraftInput): Promise<Transcript> {
  const { conversation, place } = drive.prepared;
  const read = { conversation, key: drive.key, start: place.start, submitName: drive.input.submit.name };
  const before = await readTranscript(read);

  if (Option.isSome(before.submitted)) {
    return before;
  }

  const draft = await readDraft(drive);
  const submission = await conversation.submit(draft, BACKGROUND_CONTEXT);

  await submission.wait(BACKGROUND_CONTEXT);

  return await readTranscript(read);
}

/**
 * Runs a job and returns its transcript. A job whose submission is already saved returns at once and makes no
 * request. A job a killed process left unfinished continues from its saved turns. A failed job returns once its abort
 * has stopped its conversation, and fails when that abort failed.
 */
export async function runJob(input: RunJobInput): Promise<Transcript> {
  const prepared = await prepareJob(input);

  try {
    const transcript = await settleJob({ ...input, prepared });

    await input.job.waitStopped();

    return transcript;
  } finally {
    input.sessions.drop({ sessionId: prepared.sessionId });
    input.store.registry.uninstall(prepared.built.extension);
  }
}
